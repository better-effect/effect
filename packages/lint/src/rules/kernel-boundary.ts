import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const kernelBoundaryRule: YagniRule = defineYagniRule({
  name: 'kernel-boundary',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report raw primitives outside the kernel.' },
    messages: {},
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
