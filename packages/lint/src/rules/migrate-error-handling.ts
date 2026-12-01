import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { enclosingFunction, localNameOf } from '../kit/core-ops.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { canIntroduceName } from '../kit/names.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { opNameAt, withOpName } from '../kit/op-naming.ts';
import { planCatchCause, queryOf, returnQueryOf } from './migrate-error-handling/catch-cause.ts';
import { isCausePretty, planDefectText } from './migrate-error-handling/defect-text.ts';
import { exitUsage } from './migrate-run/exit-usage.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface CalleeSwap {
  readonly name: string;
  readonly messageId: string;
  readonly arity: number;
}

const CALLEE_SWAPS: Readonly<Record<string, CalleeSwap>> = {
  mapError: { name: 'mapError', messageId: 'autoMapError', arity: 2 },
  orElseSucceed: { name: 'orElse', messageId: 'autoOrElse', arity: 2 },
  catch: { name: 'orElse', messageId: 'autoOrElse', arity: 2 },
  catchAll: { name: 'orElse', messageId: 'autoOrElse', arity: 2 },
  result: { name: 'asResult', messageId: 'autoAsResult', arity: 1 },
  either: { name: 'asResult', messageId: 'autoAsResult', arity: 1 },
};

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

interface Edit {
  readonly range: readonly [number, number];
  readonly text: string;
}

function isFunction(node: unknown): node is NodeRecord {
  return (
    isRecord(node) &&
    (node['type'] === 'ArrowFunctionExpression' || node['type'] === 'FunctionExpression')
  );
}

/** True for a callee that can name an Effect member: a member expression or a bare identifier. */
function isMemberCallee(callee: unknown): callee is NodeRecord {
  return (
    isRecord(callee) && (callee['type'] === 'MemberExpression' || callee['type'] === 'Identifier')
  );
}

/** Arguments of `call` when it calls `Effect.<member>`, else undefined. */
function effectArgs(
  call: unknown,
  member: string,
  bindings: Bindings,
): readonly NodeRecord[] | undefined {
  if (!isRecord(call) || call['type'] !== 'CallExpression' || !isMemberCallee(call['callee'])) {
    return undefined;
  }
  const used = resolveEffectMember(asNode(call['callee']), bindings);
  return used?.module === 'Effect' && used.member === member
    ? (call['arguments'] as readonly NodeRecord[])
    : undefined;
}

/** The only argument, or undefined when there are none or several. */
function soleArg(args: readonly NodeRecord[] | undefined): NodeRecord | undefined {
  return args?.length === 1 ? args[0] : undefined;
}

/** Edit that replaces the body `Effect.succeed(v)` by `v`, parenthesised where an arrow body needs it. */
function succeedEdit(body: NodeRecord, argument: NodeRecord, argText: string): Edit {
  const wrap = argument['type'] === 'ObjectExpression' || argument['type'] === 'SequenceExpression';
  return { range: rangeOf(body), text: wrap ? `(${argText})` : argText };
}

/** What a rewrite of one call needs to know: the call, its Effect member, its arguments and callee range. */
interface CallSite {
  readonly node: Node;
  readonly call: NodeRecord;
  readonly args: readonly NodeRecord[];
  readonly calleeRange: readonly [number, number];
}

function insideYieldOperand(node: NodeRecord): boolean {
  let current = parentOf(node);
  while (current !== undefined) {
    if (current['type'] === 'YieldExpression') return true;
    if (isFunction(current) || current['type'] === 'FunctionDeclaration') return false;
    current = parentOf(current);
  }
  return false;
}

/** Rewrites Effect error handling (catchTag(s), catch, mapError, result, catchCause, exit) into better-effect. */
export const migrateErrorHandlingRule: YagniRule = defineYagniRule({
  name: 'migrate-error-handling',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Replace Effect error handling combinators with recover, orElse and settle.',
      url: guideUrl('error-handling'),
    },
    messages: messagesOf('migrate-error-handling'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    /** SP-15 name of an op written at `call`: the explicit name, else the binding, else the site name. */
    const opNameFor = (call: NodeRecord, explicit?: string): string =>
      explicit ?? opNameAt(call, context.filename, context.sourceCode.text);

    /** Name a handler gets from its key: an identifier, or a string literal that is one. */
    const keyName = (key: unknown): string | undefined => {
      if (!isRecord(key)) return undefined;
      if (key['type'] === 'Identifier') return String(key['name']);
      return key['type'] === 'Literal' &&
        typeof key['value'] === 'string' &&
        IDENTIFIER.test(key['value'])
        ? key['value']
        : undefined;
    };

    /** Edit for one handler function: unwraps `Effect.succeed(v)`; `failing` collects `Effect.fail` bodies. */
    const handlerEdit = (
      value: unknown,
      failing: Edit[],
      name: string | undefined,
    ): Edit | undefined => {
      if (!isFunction(value)) return undefined;
      const body = value['body'];
      if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
      const text = context.sourceCode.text;
      const succeed = soleArg(effectArgs(body, 'succeed', bindings));
      if (succeed !== undefined) return succeedEdit(body, succeed, text.slice(...rangeOf(succeed)));
      const fail = soleArg(effectArgs(body, 'fail', bindings));
      if (fail?.['type'] === 'NewExpression') {
        const klass = text.slice(...rangeOf(fail['callee'] as NodeRecord));
        failing.push({
          range: rangeOf(body),
          text: withOpName(
            `${emittedName(context.sourceCode, 'op')}<{ errors: ${klass} }>()(async ({ fail }) => fail(${text.slice(...rangeOf(fail))}))`,
            opNameFor(value, name),
          ),
        });
      }
      return undefined;
    };

    /** Edits for every handler of a `catchTags` object (non-objects have none). */
    const handlerEdits = (handlers: unknown, failing: Edit[]): Edit[] => {
      if (!isRecord(handlers) || handlers['type'] !== 'ObjectExpression') return [];
      const edits: Edit[] = [];
      for (const property of handlers['properties'] as readonly NodeRecord[]) {
        const edit =
          property['type'] === 'Property'
            ? handlerEdit(property['value'], failing, keyName(property['key']))
            : undefined;
        if (edit !== undefined) edits.push(edit);
      }
      return edits;
    };

    const splice = (call: NodeRecord, edits: readonly Edit[]): string => {
      const text = context.sourceCode.text;
      const [start, end] = rangeOf(call);
      let out = '';
      let position = start;
      for (const edit of [...edits].sort((a, b) => a.range[0] - b.range[0])) {
        out += text.slice(position, edit.range[0]) + edit.text;
        position = edit.range[1];
      }
      return out + text.slice(position, end);
    };

    type ScopeArgument = Parameters<typeof context.sourceCode.getScope>[0];

    /** Declarator that receives `Effect.exit(x)` directly or as `await use(Effect.exit(x))` (`use` under its local name). */
    const exitDeclarator = (call: NodeRecord): NodeRecord | undefined => {
      let holder = parentOf(call);
      const callee = holder?.['callee'];
      if (
        holder?.['type'] === 'CallExpression' &&
        isRecord(callee) &&
        callee['name'] === localNameOf(enclosingFunction(call), 'use') &&
        parentOf(holder)?.['type'] === 'AwaitExpression'
      ) {
        holder = parentOf(parentOf(holder) as NodeRecord);
      }
      return holder?.['type'] === 'VariableDeclarator' ? holder : undefined;
    };

    const checkExit = (
      node: Node,
      call: NodeRecord,
      calleeRange: readonly [number, number],
    ): void => {
      const swapCallee = (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> =>
        fixer.replaceTextRange([calleeRange[0], calleeRange[1]], 'settle');
      const declarator = exitDeclarator(call);
      const usage =
        declarator === undefined ? undefined : exitUsage(context.sourceCode, declarator, bindings);
      if (usage === undefined) {
        context.report({ node, messageId: 'autoSettleExit', fix: swapCallee });
        return;
      }
      const fix = (fixer: Fixer): ReturnType<Fixer['replaceTextRange']>[] => [
        swapCallee(fixer),
        ...usage.edits.map((edit) =>
          fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
        ),
      ];
      if (usage.unrecognised.length === 0) {
        context.report({ node, messageId: 'autoSettleExit', fix });
        return;
      }
      usage.unrecognised.forEach((use, index) => {
        context.report({
          node: asNode(use),
          messageId: 'fallbackExitUsage',
          ...(index === 0 ? { fix } : {}),
        });
      });
    };

    const checkCatchIf = (node: Node, call: NodeRecord, args: readonly NodeRecord[]): void => {
      const [operand, predicate, handler] = args;
      if (
        args.length !== 3 ||
        operand === undefined ||
        predicate === undefined ||
        handler === undefined ||
        args.some((arg) => arg['type'] === 'SpreadElement')
      ) {
        context.report({ node, messageId: 'fallbackCause' });
        return;
      }
      const code = context.sourceCode;
      const scope = code.getScope(asNode(call) as unknown as ScopeArgument);
      let name = 'e';
      for (let counter = 2; !canIntroduceName(scope, name); counter += 1)
        name = `e${String(counter)}`;
      const callable = (arg: NodeRecord): string =>
        arg['type'] === 'Identifier' || arg['type'] === 'MemberExpression'
          ? code.getText(asNode(arg))
          : `(${code.getText(asNode(arg))})`;
      const sources = [queryOf(operand), returnQueryOf(handler)]
        .filter((query): query is string => query !== undefined)
        .map((query) => `ErrorOf<${query}>`);
      const spec = sources.length === 0 ? '' : `<{ errors: ${sources.join(' | ')} }>`;
      const opText = withOpName(
        `${emittedName(context.sourceCode, 'op')}${spec}()(async ({ use, fail }) => (${callable(predicate)}(${name}) ? await use(${callable(handler)}(${name})) : fail(${name})))`,
        opNameFor(call),
      );
      const text = `${emittedName(context.sourceCode, 'orElse')}(${code.getText(asNode(operand))}, (${name}) => ${opText})`;
      const [start, end] = rangeOf(call);
      context.report({
        node,
        messageId: 'autoCatchIf',
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
      });
    };

    const checkSwap = ({ node, calleeRange }: CallSite, swap: CalleeSwap): void => {
      if (hasPendingInnerUse(node, bindings)) {
        context.report({ node, messageId: 'pendingInner' });
        return;
      }
      context.report({
        node,
        messageId: swap.messageId,
        fix: (fixer: Fixer) =>
          fixer.replaceTextRange(
            [calleeRange[0], calleeRange[1]],
            emittedName(context.sourceCode, swap.name),
          ),
      });
    };

    const checkFallback = ({ node }: CallSite): void => {
      context.report({ node, messageId: 'fallbackCause' });
    };

    const checkExitCall = ({ node, call, args, calleeRange }: CallSite): void => {
      if (args.length === 1) checkExit(node, call, calleeRange);
      else context.report({ node, messageId: 'fallbackExitUsage' });
    };

    const checkCatchIfCall = ({ node, call, args }: CallSite): void => {
      checkCatchIf(node, call, args);
    };

    const checkCauseCall = ({ node, call }: CallSite): void => {
      const plan = planCatchCause(context.sourceCode, bindings, call, opNameFor(call));
      if (plan.kind === 'fallback') {
        context.report({ node, messageId: 'fallbackCause' });
        return;
      }
      context.report({
        node,
        messageId: 'autoSettleBody',
        fix: (fixer: Fixer) => fixer.replaceTextRange([plan.range[0], plan.range[1]], plan.text),
      });
    };

    /** Key a `catchTag` tag argument gets in the `recover` object. */
    const tagKey = (tag: NodeRecord): string => {
      const text = context.sourceCode.getText(asNode(tag));
      if (tag['type'] !== 'Literal' || typeof tag['value'] !== 'string') return `[${text}]`;
      return IDENTIFIER.test(tag['value']) ? tag['value'] : text;
    };

    const checkCatchTag = ({ node, call, args }: CallSite): void => {
      const [a] = args;
      const handlerNode = args[args.length - 1];
      if (a === undefined || args.length < 3 || handlerNode === undefined) return;
      const tags = args.slice(1, -1);
      const failing: Edit[] = [];
      const edit = handlerEdit(handlerNode, failing, keyName(tags[0]));
      const handler = splice(handlerNode, [...(edit === undefined ? [] : [edit]), ...failing]);
      const keys = tags.map(tagKey);
      reportRecover(
        node,
        failing.length > 0,
        `${emittedName(context.sourceCode, 'recover')}(${context.sourceCode.getText(asNode(a))}, { ${keys.map((key) => `${key}: ${handler}`).join(', ')} })`,
        call,
      );
    };

    const checkCatchTags = ({ node, call, args, calleeRange }: CallSite): void => {
      const [a, b] = args;
      if (a === undefined || args.length !== 2) return;
      const failing: Edit[] = [];
      const edits = [...handlerEdits(b, failing), ...failing];
      const swapCallee: Edit = {
        range: [calleeRange[0], calleeRange[1]],
        text: emittedName(context.sourceCode, 'recover'),
      };
      reportRecover(node, failing.length > 0, splice(call, [swapCallee, ...edits]), call);
    };

    const checkers: ReadonlyMap<string, (site: CallSite) => void> = new Map([
      ['sandbox', checkFallback],
      ['exit', checkExitCall],
      ['catchIf', checkCatchIfCall],
      ['catchCause', checkCauseCall],
      ['catchAllCause', checkCauseCall],
      ['catchTag', checkCatchTag],
      ['catchTags', checkCatchTags],
    ]);

    const checkCausePretty = (node: Node, call: NodeRecord): void => {
      const plan = planDefectText(context.sourceCode.text, call, bindings);
      if (plan.kind === 'fallback') {
        context.report({ node, messageId: 'fallbackCausePretty' });
        return;
      }
      const [start, end] = rangeOf(call);
      context.report({
        node,
        messageId: 'autoDefectText',
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], plan.text),
      });
    };

    const check = (node: Node): void => {
      const call = asRecord(node);
      const callee = call['callee'];
      if (!isMemberCallee(callee)) return;
      if (isCausePretty(call, bindings)) {
        checkCausePretty(node, call);
        return;
      }
      const used = resolveEffectMember(asNode(callee), bindings);
      if (used?.module !== 'Effect') return;
      if (isInsideEffectGenerator(node, bindings) && !insideYieldOperand(call)) return;
      const site: CallSite = {
        node,
        call,
        args: call['arguments'] as readonly NodeRecord[],
        calleeRange: rangeOf(callee),
      };
      const swap = CALLEE_SWAPS[used.member];
      if (swap !== undefined && site.args.length === swap.arity) {
        checkSwap(site, swap);
        return;
      }
      checkers.get(used.member)?.(site);
    };

    const reportRecover = (node: Node, failing: boolean, text: string, call: NodeRecord): void => {
      const [start, end] = rangeOf(call);
      context.report({
        node,
        messageId: failing ? 'autoRecoverFail' : 'autoRecover',
        fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
      });
    };

    return {
      Program(program: Node): void {
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: check,
    };
  },
});
