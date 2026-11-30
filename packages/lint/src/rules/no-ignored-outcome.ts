import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a dropped or never-checked result of `run` or `settle` (stub: the visitor is empty until GREEN, T-935). */
export const noIgnoredOutcomeRule: YagniRule = defineYagniRule({
  name: 'no-ignored-outcome',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a run or settle result that is dropped or never checked on kind.',
    },
    messages: {
      ignoredOutcome:
        'The result of `run` or `settle` is dropped or never checked on `kind`, so a failure, an abort or a defect is lost. Fix: handle every `kind`, pass the result on, or in a test wrap it in `expectOk`.',
      expectOk:
        'A test drops the result of `run` or `settle`. Fix: wrap the awaited call in `expectOk(...)`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
