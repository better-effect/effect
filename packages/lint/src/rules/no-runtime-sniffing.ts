import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports source that reads the name or version of the runtime instead of testing for a feature (PC-011). */
export const noRuntimeSniffingRule: YagniRule = defineYagniRule({
  name: 'no-runtime-sniffing',
  meta: {
    type: 'problem',
    schema: [],
    docs: {
      description: 'Report reads of the runtime name or version; test for the feature instead.',
    },
    messages: {},
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
