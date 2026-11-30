import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingAutoDescendant } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { settleBodyText } from './migrate-error-handling/catch-cause.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

const CALLEE_SWAPS: Readonly<
  Record<string, { readonly name: string; readonly messageId: string; readonly arity: number }>
> = {
  mapError: { name: 'mapError', messageId: 'autoMapError', arity: 2 },
  orElseSucceed: { name: 'orElse', messageId: 'autoOrElse', arity: 2 },
  catch: { name: 'orElse', messageId: 'autoOrElse', arity: 2 },
  catchAll: { name: 'orElse', messageId: 'autoOrElse', arity: 2 },
  result: { name: 'asResult', messageId: 'autoAsResult', arity: 1 },
  either: { name: 'asResult', messageId: 'autoAsResult', arity: 1 },
};

const MANUAL_MEMBERS: ReadonlySet<string> = new Set(['catchIf', 'sandbox', 'catchAllCause']);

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
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect error handling combinators with recover, orElse and settle.',
      url: guideUrl('error-handling'),
    },
    messages: {
      autoRecover: 'Replace this call with `recover(x, { Tag: handler })`; see `#error-handling`.',
      autoOrElse: 'Replace this call with `orElse`; see `#error-handling`.',
      autoMapError: 'Replace this call with `mapError`; see `#error-handling`.',
      autoAsResult: 'Replace this call with `asResult`; see `#error-handling`.',
      suggestRecoverFail: 'This handler fails, so it must become an op; see `#error-handling`.',
      opHandler: 'Wrap the failure in a failing op.',
      suggestCatchCause:
        'Rewrite this `catchCause` into a `settle` body; see `#compensation-settle`.',
      suggestExit: 'Replace `Effect.exit` with `settle`; see `#error-handling`.',
      settleBody: 'Rewrite into a body that uses `settle`.',
      manualErrorHandling:
        'This error handling form has no automatic migration; see `#error-handling`.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();

    const effectCallee = (call: unknown, member: string): readonly NodeRecord[] | undefined => {
      if (!isRecord(call) || call['type'] !== 'CallExpression' || !isRecord(call['callee']))
        return undefined;
      const callee = call['callee'];
      if (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
        return undefined;
      const used = resolveEffectMember(asNode(callee), bindings);
      return used?.module === 'Effect' && used.member === member
        ? (call['arguments'] as readonly NodeRecord[])
        : undefined;
    };

    /** Edit for one handler function: unwraps `Effect.succeed(v)`; `failing` collects `Effect.fail` bodies. */
    const handlerEdit = (value: unknown, failing: Edit[]): Edit | undefined => {
      if (!isFunction(value)) return undefined;
      const body = value['body'];
      if (!isRecord(body) || body['type'] === 'BlockStatement') return undefined;
      const text = context.sourceCode.text;
      const succeed = effectCallee(body, 'succeed');
      const fail = effectCallee(body, 'fail');
      const argument = succeed?.[0] ?? fail?.[0];
      if (argument === undefined) return undefined;
      const argText = text.slice(...rangeOf(argument));
      if (succeed?.length === 1) {
        const wrap =
          argument['type'] === 'ObjectExpression' || argument['type'] === 'SequenceExpression';
        return { range: rangeOf(body), text: wrap ? `(${argText})` : argText };
      }
      if (fail?.length === 1 && argument['type'] === 'NewExpression') {
        const klass = text.slice(...rangeOf(argument['callee'] as NodeRecord));
        failing.push({
          range: rangeOf(body),
          text: `op<{ errors: ${klass} }>()(async ({ fail }) => fail(${argText}))`,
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
          property['type'] === 'Property' ? handlerEdit(property['value'], failing) : undefined;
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

    const check = (node: Node): void => {
      const call = asRecord(node);
      const callee = call['callee'];
      if (
        !isRecord(callee) ||
        (callee['type'] !== 'MemberExpression' && callee['type'] !== 'Identifier')
      )
        return;
      const used = resolveEffectMember(asNode(callee), bindings);
      if (used?.module !== 'Effect') return;
      if (isInsideEffectGenerator(node, bindings) && !insideYieldOperand(call)) return;
      const member = used.member;
      const args = call['arguments'] as readonly NodeRecord[];
      const [a, b, c] = args;
      const [start, end] = rangeOf(call);
      const [calleeStart, calleeEnd] = rangeOf(callee);
      const code = context.sourceCode;
      const replaceWith =
        (text: string) =>
        (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> =>
          fixer.replaceTextRange([start, end], text);

      const swap = CALLEE_SWAPS[member];
      if (swap !== undefined && args.length === swap.arity) {
        if (hasPendingAutoDescendant(node, bindings))
          context.report({ node, messageId: swap.messageId });
        else {
          context.report({
            node,
            messageId: swap.messageId,
            fix: (fixer: Fixer) => fixer.replaceTextRange([calleeStart, calleeEnd], swap.name),
          });
        }
        return;
      }
      if (MANUAL_MEMBERS.has(member)) {
        context.report({ node, messageId: 'manualErrorHandling' });
        return;
      }
      if (member === 'exit' && args.length === 1) {
        context.report({
          node,
          messageId: 'suggestExit',
          suggest: [
            {
              messageId: 'settleBody',
              fix: (fixer: Fixer) => fixer.replaceTextRange([calleeStart, calleeEnd], 'settle'),
            },
          ],
        });
        return;
      }
      if (member === 'catchCause') {
        const text = settleBodyText(args, code, bindings);
        if (text === undefined) {
          context.report({ node, messageId: 'manualErrorHandling' });
          return;
        }
        context.report({
          node,
          messageId: 'suggestCatchCause',
          suggest: [{ messageId: 'settleBody', fix: replaceWith(text) }],
        });
        return;
      }
      if (member !== 'catchTag' && member !== 'catchTags') return;
      if (member === 'catchTag' && args.length > 3) {
        context.report({ node, messageId: 'manualErrorHandling' });
        return;
      }
      if (a === undefined || args.length !== (member === 'catchTag' ? 3 : 2)) return;
      const failing: Edit[] = [];
      if (member === 'catchTag' && b !== undefined && c !== undefined) {
        const key =
          b['type'] === 'Literal' && typeof b['value'] === 'string'
            ? IDENTIFIER.test(b['value'])
              ? b['value']
              : code.getText(asNode(b))
            : `[${code.getText(asNode(b))}]`;
        const edit = handlerEdit(c, failing);
        const handler = splice(c, [...(edit === undefined ? [] : [edit]), ...failing]);
        reportRecover(
          node,
          failing.length > 0,
          `recover(${code.getText(asNode(a))}, { ${key}: ${handler} })`,
          call,
        );
        return;
      }
      const edits = [...handlerEdits(b, failing), ...failing];
      const swapCallee: Edit = { range: [calleeStart, calleeEnd], text: 'recover' };
      reportRecover(node, failing.length > 0, splice(call, [swapCallee, ...edits]), call);
    };

    const reportRecover = (node: Node, failing: boolean, text: string, call: NodeRecord): void => {
      const [start, end] = rangeOf(call);
      const fix = (fixer: Fixer): ReturnType<Fixer['replaceTextRange']> =>
        fixer.replaceTextRange([start, end], text);
      if (failing) {
        context.report({
          node,
          messageId: 'suggestRecoverFail',
          suggest: [{ messageId: 'opHandler', fix }],
        });
      } else {
        context.report({ node, messageId: 'autoRecover', fix });
      }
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
