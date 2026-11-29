import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `onlyOps` option: every exported function is checked, not only op factories. */
export const DEFAULT_ONLY_OPS = false;

/** Requires a declared return type on exported functions and exported arrow-function constants. */
export const explicitReturnTypeRule: YagniRule = defineYagniRule({
  name: 'explicit-return-type',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { onlyOps: { type: 'boolean' } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Require a declared return type on exported functions.',
    },
    messages: {
      missingReturnType: 'Declare the return type of this exported function.',
      addReturnType: 'Insert the inferred return type.',
    },
  },
  defaultOptions: [{ onlyOps: DEFAULT_ONLY_OPS }],
  createOnce: () => ({}),
});
