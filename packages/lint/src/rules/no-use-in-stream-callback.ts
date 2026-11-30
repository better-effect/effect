import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports `use(...)` inside a stream element callback; the fix returns the op instead. */
export const noUseInStreamCallbackRule: YagniRule = defineYagniRule({
  name: 'no-use-in-stream-callback',
  meta: {
    type: 'suggestion',
    fixable: 'code',
    schema: [],
    docs: { description: 'Report `use(...)` inside a stream element callback.' },
    messages: {
      useInStreamCallback:
        '`use(...)` inside a stream element callback ties the element to the body and loses the per-element signal. Fix: return the op instead of calling `use`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
