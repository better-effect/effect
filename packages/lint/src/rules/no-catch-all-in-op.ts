import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a catch inside an op body that turns every caught error into `return fail(...)` (report only; stub until GREEN, T-913). */
export const noCatchAllInOpRule: YagniRule = defineYagniRule({
  name: 'no-catch-all-in-op',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report a catch-all that turns defects into typed failures in an op.' },
    messages: {
      catchAllToFailure:
        'A bare `catch` turns every error, including defects, into a typed failure. Fix: use `recover` and list the tags you handle; let defects pass through.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
