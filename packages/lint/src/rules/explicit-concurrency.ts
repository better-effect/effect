import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports `all` / `allSettled` without `concurrency` (stub: the visitor is empty until GREEN, T-931). */
export const explicitConcurrencyRule: YagniRule = defineYagniRule({
  name: 'explicit-concurrency',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description:
        'Require `all` and `allSettled` to state `concurrency` (opt-in style rule, LB-01).',
    },
    messages: {
      missingConcurrency:
        "`all` is called without `concurrency`, so a reader has to know the default. Fix: State it, for example `{ concurrency: 1 }` or `{ concurrency: 'unbounded' }`.",
      addConcurrencyOne: 'Run the ops one after another. Fix: Add `concurrency: 1` to the options.',
      addConcurrencyUnbounded:
        "Start all ops at once, as `Promise.all` does. Fix: Add `concurrency: 'unbounded'` to the options.",
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
