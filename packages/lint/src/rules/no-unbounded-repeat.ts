import type { Node } from '@oxlint/plugins';
import { asNode, parentOf } from '../kit/ast.ts';
import type { NodeRecord } from '../kit/ast.ts';
import { importedCallMatcher, importedCallsOf } from '../kit/better-effect-imports.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { setsNoneOf } from '../kit/options.ts';
import { messagesOf } from '../catalogue.ts';

/** Option keys of `repeat` that end it. */
export const REPEAT_BOUND_KEYS: readonly string[] = ['times', 'until', 'while'];

/** Option key of `run` that carries the signal. */
export const RUN_SIGNAL_KEY = 'signal';

/** True when `call` is the first argument of a call of `run` that may carry a signal. */
function runWithSignal(
  call: NodeRecord,
  isCallOf: (node: NodeRecord, exportName: string) => boolean,
): boolean {
  const parent = parentOf(call);
  if (parent === undefined || parent['type'] !== 'CallExpression') return false;
  const args = parent['arguments'];
  if (!Array.isArray(args) || args[0] !== call || !isCallOf(parent, 'run')) return false;
  return !setsNoneOf(parent, 2, [RUN_SIGNAL_KEY]);
}

/** Reports a `repeat` that has no bound and no signal. */
export const noUnboundedRepeatRule: YagniRule = defineYagniRule({
  name: 'no-unbounded-repeat',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a repeat with no times, until or while bound and no signal.' },
    messages: messagesOf('no-unbounded-repeat'),
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(program: Node): void {
      const isCallOf = importedCallMatcher(context, program);
      for (const call of importedCallsOf(context, program, 'repeat')) {
        if (setsNoneOf(call, 1, REPEAT_BOUND_KEYS) && !runWithSignal(call, isCallOf)) {
          context.report({ node: asNode(call), messageId: 'unboundedRepeat' });
        }
      }
    },
  }),
});
