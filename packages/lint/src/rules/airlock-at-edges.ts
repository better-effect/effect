import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports `airlock` calls outside a border folder and the kernel (DL-196). */
export const airlockAtEdgesRule: YagniRule = defineYagniRule({
  name: 'airlock-at-edges',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report airlock calls outside a border folder and the kernel.' },
    messages: {},
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
