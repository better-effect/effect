import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports `handle.value` that is stored or returned past the block holding the handle (stub: empty visitor until GREEN, T-951). */
export const noEscapingLeaseValueRule: YagniRule = defineYagniRule({
  name: 'no-escaping-lease-value',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a lease or resource value that outlives its block.' },
    messages: {
      escapingLeaseValue:
        '`lease.value` is stored or returned past the lease block, so it may be disposed when used. Fix: Keep every use inside the lease block',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
