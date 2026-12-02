import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a bare `Error` that non-test code builds, so that app errors get a class with a name (DL-122). */
export const noGenericErrorRule: YagniRule = defineYagniRule({
  name: 'no-generic-error',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description:
        'Report a bare Error built in non-test code; declare a NamedError class instead.',
    },
    messages: { genericError: 'not implemented' },
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
