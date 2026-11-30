import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/** Reports a dep the op spec declares but the op body never reads (G8 EA-07); suggests removing it from the spec. */
export const noUnusedDepsRule: YagniRule = defineYagniRule({
  name: 'no-unused-deps',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: { description: 'Report a dep an op declares but its body never reads.' },
    messages: messagesOf('no-unused-deps'),
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
