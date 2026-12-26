import type { Fixer, Node, SourceCode } from '@oxlint/plugins';
import { emittedName } from '../kit/emitted-names.ts';
import { asNode, asRecord, isRecord, nodesOf, parentOf, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { enclosingFunction, localNameOf } from '../kit/core-ops.ts';
import { reportExitRewrite } from '../kit/exit-report.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { isInsideEffectGenerator, resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { canIntroduceName } from '../kit/names.ts';
import { isProgramNode, scopeAt } from '../kit/node-guards.ts';
import { hasPendingInnerUse } from '../kit/ownership.ts';
import { guideURL } from '../mapping.ts';
import { opNameAt, withOpName } from '../kit/op-naming.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { planCatchCause, queryOf, returnQueryOf } from './migrate-error-handling/catch-cause.ts';
import { isCausePretty, planDefectText } from './migrate-error-handling/defect-text.ts';
import { orElseSucceedEdits } from './migrate-error-handling/or-else-succeed.ts';
import {
  isFunction,
  isMemberCallee,
  planCatchTag,
  planCatchTags,
} from './migrate-error-handling/recover.ts';
import type { RecoverContext, RecoverPlan } from './migrate-error-handling/recover.ts';
import { exitUsage } from './migrate-run/exit-usage.ts';
import { messagesOf } from '../catalogue.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

interface CalleeSwap {
  readonly name: string;
  readonly messageId: string;
  readonly arity: number;
}

function freshErrorName(sourceCode: SourceCode, call: NodeRecord): string {
  const scope = scopeAt(sourceCode, call);
  let name = 'e';
  for (let counter = 2; scope !== null && !canIntroduceName(scope, name); counter += 1) {
    name = `e${String(counter)}`;
  }
  return name;
}

const CALLEE_SWAPS: Readonly<Record<string, CalleeSwap>> = Object.freeze({
  mapError: Object.freeze({ name: 'mapError', messageId: 'autoMapError', arity: 2 }),
  catch: Object.freeze({ name: 'orElse', messageId: 'autoOrElse', arity: 2 }),
  catchAll: Object.freeze({ name: 'orElse', messageId: 'autoOrElse', arity: 2 }),
  result: Object.freeze({ name: 'asResult', messageId: 'autoAsResult', arity: 1 }),
  either: Object.freeze({ name: 'asResult', messageId: 'autoAsResult', arity: 1 }),
});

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

const createMigrateErrorHandlingRule = (): YagniRule =>
  defineYagniRule({
    name: 'migrate-error-handling',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace Effect error handling combinators with recover, orElse and settle.',
        url: guideURL('error-handling'),
      },
      messages: messagesOf('migrate-error-handling'),
    },
    defaultOptions: [],
    createOnce: (context) => {
      let bindings: Bindings = new Map();

      const opNameFor = (call: NodeRecord, explicit?: string): string =>
        explicit ?? opNameAt(call, context.filename, context.sourceCode.text);

      const isUseCall = (call: NodeRecord, holder: NodeRecord | undefined): boolean => {
        const callee = holder?.['callee'];
        return (
          holder?.['type'] === 'CallExpression' &&
          isRecord(callee) &&
          callee['name'] === localNameOf(enclosingFunction(call), 'use')
        );
      };

      const exitDeclarator = (call: NodeRecord): NodeRecord | undefined => {
        const direct = parentOf(call);
        const awaited = direct === undefined ? undefined : parentOf(direct);
        const viaUse = isUseCall(call, direct) && awaited?.['type'] === 'AwaitExpression';
        const holder = viaUse ? parentOf(awaited) : direct;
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
          declarator === undefined
            ? undefined
            : exitUsage(context.sourceCode, declarator, bindings);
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
        reportExitRewrite(context, { node, messageId: 'autoSettleExit', fix }, usage.unrecognised);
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
        const name = freshErrorName(code, call);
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

      const checkOrElseSucceed = ({ node, call, args, calleeRange }: CallSite): void => {
        const [, thunk] = args;
        if (args.length !== 2 || thunk === undefined || thunk['type'] === 'SpreadElement') return;
        if (hasPendingInnerUse(node, bindings)) {
          context.report({ node, messageId: 'pendingInner' });
          return;
        }
        const { sourceCode } = context;
        const edits = orElseSucceedEdits({
          sourceCode,
          calleeRange,
          thunk,
          opName: opNameFor(call),
        });
        context.report({
          node,
          messageId: 'autoOrElse',
          fix: (fixer: Fixer) =>
            edits.map(({ range, text }) => fixer.replaceTextRange([range[0], range[1]], text)),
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

      const recoverContext = (): RecoverContext => ({
        sourceCode: context.sourceCode,
        bindings,
        opNameFor,
        errorName: (call) => freshErrorName(context.sourceCode, call),
      });

      const reportRecover = (node: Node, call: NodeRecord, plan: RecoverPlan | undefined): void => {
        if (plan === undefined) return;
        const [start, end] = rangeOf(call);
        context.report({
          node,
          messageId: plan.failing ? 'autoRecoverFail' : 'autoRecover',
          fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], plan.text),
        });
      };

      const checkCatchTag = ({ node, call, args }: CallSite): void => {
        reportRecover(node, call, planCatchTag(recoverContext(), call, args));
      };

      const checkCatchTags = ({ node, call, args, calleeRange }: CallSite): void => {
        reportRecover(node, call, planCatchTags(recoverContext(), call, args, calleeRange));
      };

      const checkers: ReadonlyMap<string, (site: CallSite) => void> = new Map([
        ['orElseSucceed', checkOrElseSucceed],
        ['sandbox', checkFallback],
        ['exit', checkExitCall],
        ['catchIf', checkCatchIfCall],
        ['catchCause', checkCauseCall],
        ['catchAllCause', checkCauseCall],
        ['catchTag', checkCatchTag],
        ['catchTags', checkCatchTags],
      ]);

      const checkCausePretty = (node: Node, call: NodeRecord): void => {
        const plan = planDefectText(context.sourceCode, call, bindings);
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
          args: nodesOf(call['arguments']),
          calleeRange: rangeOf(callee),
        };
        const swap = CALLEE_SWAPS[used.member];
        if (site.args.length === swap?.arity) {
          checkSwap(site, swap);
          return;
        }
        checkers.get(used.member)?.(site);
      };

      return {
        Program(program: Node): void {
          if (isProgramNode(program)) {
            bindings = collectBindingsWithGlobals(context.sourceCode, program);
          }
        },
        CallExpression: check,
      };
    },
  });

export const migrateErrorHandlingRule: YagniRule = Object.freeze(
  withEslintCreate('migrate-error-handling', createMigrateErrorHandlingRule()),
);
