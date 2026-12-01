import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/**
 * RED stub of T-1523 (DL-95 Q-LT-23): the rule `no-tag-class-mismatch` under its new id. It reports nothing until
 * the GREEN moves the behaviour of `no-tag-class-mismatch.ts` here.
 */
export const noNameClassMismatchRule: YagniRule = defineYagniRule({
  name: 'no-name-class-mismatch',
  meta: {
    type: 'problem',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { allowedBases: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require a failure class and its name string to agree.' },
    messages: messagesOf('no-name-class-mismatch'),
  },
  defaultOptions: [{ allowedBases: ['Timeout', 'OpFailure'] }],
  createOnce: () => ({}),
});
