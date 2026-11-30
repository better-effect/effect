import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a `wire` factory that returns `ok(...)` or `err(...)` (stub: empty visitor until GREEN, T-955). */
export const noResultInFactoryRule: YagniRule = defineYagniRule({
  name: 'no-result-in-factory',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report a wire factory that returns a Result instead of the dependency.' },
    messages: {
      resultInFactory:
        'A `wire` factory returns `ok(...)` or `err(...)`, which would be stored as the dependency itself. Fix: Return the value, or raise a typed failure through the factory context `fail`',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
