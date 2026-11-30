import type { ESTree, Fixer, Node } from '@oxlint/plugins';
import { asNode, asRecord, isRecord, rangeOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { resolveEffectMember } from '../kit/effect-bindings.ts';
import type { EffectBinding } from '../kit/effect-bindings.ts';
import { collectBindingsWithGlobals } from '../kit/global-bindings.ts';
import { hasPendingAutoDescendant } from '../kit/ownership.ts';
import { guideUrl } from '../mapping.ts';
import { declaratorOfAwaitedRun, exitUsageEdits } from './migrate-run/exit-usage.ts';
import { rejectionInspections } from './migrate-run/wrap-info.ts';

type Bindings = ReadonlyMap<string, EffectBinding>;

/** Rewrites Effect run functions (runPromise, runPromiseExit, runSync, runFork) into `runOrThrow` and `settle`. */
export const migrateRunRule: YagniRule = defineYagniRule({
  name: 'migrate-run',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect run functions with runOrThrow and settle.',
      url: guideUrl('running'),
    },
    messages: {
      autoRunOrThrow: 'Replace this run call with `runOrThrow`; see `#running`.',
      autoRunExit: 'Replace this exit run with `runOrThrow(settle(...))`; see `#running`.',
      suggestRunExit:
        'Replace this exit run with `runOrThrow(settle(...))` and review the exit usage; see `#running`.',
      settleExit: 'Rewrite the run call to `runOrThrow(settle(...))`.',
      manualRunSync:
        'An op is async and has no synchronous run: make it a plain function or await run(...); see `#running`.',
      infoOpFailureWrap:
        'runOrThrow rejects with an OpFailure whose `error` field is the original failure; check this rejection.',
    },
  },
  defaultOptions: [],
  createOnce: (context) => {
    let bindings: Bindings = new Map();
    let informed = new WeakSet<object>();

    /** Replacement text of a run call: `runOrThrow(p)` or `runOrThrow(p, {}, options)`, wrapped in `settle` for exits. */
    const runText = (args: readonly NodeRecord[], exit: boolean): string | undefined => {
      const [operand, options] = args;
      if (
        operand === undefined ||
        args.length > 2 ||
        args.some((a) => a['type'] === 'SpreadElement')
      ) {
        return undefined;
      }
      const operandText = context.sourceCode.getText(asNode(operand));
      const subject = exit ? `settle(${operandText})` : operandText;
      return options === undefined
        ? `runOrThrow(${subject})`
        : `runOrThrow(${subject}, {}, ${context.sourceCode.getText(asNode(options))})`;
    };

    const informRejection = (call: NodeRecord): void => {
      for (const inspected of rejectionInspections(call)) {
        if (informed.has(inspected)) continue;
        informed.add(inspected);
        context.report({ node: asNode(inspected), messageId: 'infoOpFailureWrap' });
      }
    };

    const checkExitRun = (call: NodeRecord, text: string | undefined): void => {
      const node = asNode(call);
      const [start, end] = rangeOf(call);
      const declarator = declaratorOfAwaitedRun(node);
      const edits =
        declarator === undefined
          ? undefined
          : exitUsageEdits(context.sourceCode, declarator, bindings);
      const pending = hasPendingAutoDescendant(node, bindings);
      if (text === undefined) {
        context.report({ node, messageId: 'suggestRunExit' });
      } else if (edits === undefined) {
        context.report({
          node,
          messageId: 'suggestRunExit',
          suggest: [
            {
              messageId: 'settleExit',
              fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
            },
          ],
        });
      } else if (pending) {
        context.report({ node, messageId: 'autoRunExit' });
      } else {
        context.report({
          node,
          messageId: 'autoRunExit',
          fix: (fixer: Fixer) => [
            fixer.replaceTextRange([start, end], text),
            ...edits.map((edit) =>
              fixer.replaceTextRange([edit.range[0], edit.range[1]], edit.text),
            ),
          ],
        });
      }
    };

    const checkCall = (node: Node): void => {
      const record = asRecord(node);
      const callee = record['callee'];
      if (!isRecord(callee) || callee['type'] !== 'MemberExpression') return;
      const use = resolveEffectMember(asNode(callee), bindings);
      if (use?.module !== 'Effect') return;
      const args = record['arguments'] as readonly NodeRecord[];
      if (use.member === 'runPromise') {
        const text = runText(args, false);
        const [start, end] = rangeOf(record);
        if (text === undefined || hasPendingAutoDescendant(node, bindings)) {
          context.report({ node, messageId: 'autoRunOrThrow' });
        } else {
          context.report({
            node,
            messageId: 'autoRunOrThrow',
            fix: (fixer: Fixer) => fixer.replaceTextRange([start, end], text),
          });
        }
        informRejection(record);
      } else if (use.member === 'runPromiseExit') {
        checkExitRun(record, runText(args, true));
      } else if (
        use.member === 'runSync' ||
        use.member === 'runSyncExit' ||
        use.member === 'runFork'
      ) {
        context.report({ node, messageId: 'manualRunSync' });
      }
    };

    return {
      Program(program: Node): void {
        informed = new WeakSet<object>();
        bindings = collectBindingsWithGlobals(
          context.sourceCode,
          program as unknown as ESTree.Program,
        );
      },
      CallExpression: checkCall,
    };
  },
});
