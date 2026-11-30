import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a `retry` call that sets no `retryOnError` filter (stub: empty visitor until GREEN, T-959). */
export const noUnfilteredRetryRule: YagniRule = defineYagniRule({
  name: 'no-unfiltered-retry',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a retry that does not filter failures with retryOnError.' },
    messages: {
      unfilteredRetry:
        '`retry` without `retryOnError` retries permanent failures such as `NotFound`. Fix: Add `retryOnError` with the transient tags',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
