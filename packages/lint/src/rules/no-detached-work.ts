import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports work started outside a structured scope (stub: the visitor is empty until GREEN, T-923). */
export const noDetachedWorkRule: YagniRule = defineYagniRule({
  name: 'no-detached-work',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report `void run(...)` and timer callbacks that start ops, which nobody waits for.',
    },
    messages: {
      detachedWork:
        'Work is started outside the structured scope (`queueMicrotask`, `setTimeout` or `setImmediate` callbacks that call ops, `void run(...)`), so nobody waits for it or cancels it. Fix: Use `s.spawn` inside a scope.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
