import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a catch or `.catch` in an op that eats an abort (stub: the visitor is empty until GREEN, T-917). */
export const noSignalSwallowRule: YagniRule = defineYagniRule({
  name: 'no-signal-swallow',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a catch inside an op that handles an abort and never rethrows it.',
    },
    messages: {
      abortSwallowed:
        'This catch or ignored result eats an abort, so a cancelled run carries on as if nothing happened. Fix: Rethrow the abort, or move the recovery into `recover` or `orElse`.',
      rethrowAbort:
        'Rethrow the abort before the catch block handles the error. Fix: Add a check of the run signal that rethrows the error as the first statement of the catch block.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
