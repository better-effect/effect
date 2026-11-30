import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Options of `loop-checks-signal`. */
export interface LoopChecksSignalOptions {
  /** Also check `for...of` and `for...in` loops. */
  readonly includeForOf: boolean;
}

/** Default of `includeForOf`: those loops are bounded by their collection. */
export const DEFAULT_INCLUDE_FOR_OF = false;

/** Default options. */
export const DEFAULT_LOOP_CHECKS_SIGNAL_OPTIONS: LoopChecksSignalOptions = {
  includeForOf: DEFAULT_INCLUDE_FOR_OF,
};

/** Reports a loop in an op that never awaits and never reads the signal (stub: the visitor is empty until GREEN, T-925). */
export const loopChecksSignalRule: YagniRule = defineYagniRule({
  name: 'loop-checks-signal',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { includeForOf: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report a loop in an op that cannot be interrupted by a cancel.' },
    messages: {
      loopIgnoresSignal:
        'A loop in an op never awaits and never checks the signal, so a cancel cannot interrupt it. Fix: Add `signal.throwIfAborted()` in the loop body, or `await yieldNow()` in a long CPU loop.',
      throwIfAborted:
        'Check the run signal at the start of each pass. Fix: Add `<signal>.throwIfAborted();` as the first statement of the loop body.',
    },
  },
  defaultOptions: [DEFAULT_LOOP_CHECKS_SIGNAL_OPTIONS],
  createOnce: () => ({}),
});
