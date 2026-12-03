import { messagesOf } from '../catalogue.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a `retryIf` predicate that the types show takes the error; needs types. */
export const noRetryIfRule: YagniRule = defineYagniRule({
  name: 'no-retry-if',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    messages: messagesOf('no-retry-if'),
    docs: {
      description:
        'Report a retryIf predicate that the types show takes the error; type-aware ESLint only (oxlint and rslint skip it).',
    },
  },
  defaultOptions: [],
  createOnce: () => {
    throw new Error('not implemented');
  },
});
