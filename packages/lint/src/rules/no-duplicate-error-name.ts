import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/**
 * RED stub of T-1523 (DL-95 Q-LT-23): the rule `unique-tag` under its new id. It reports nothing until the GREEN
 * moves the behaviour of `unique-tag.ts` here.
 */
export const noDuplicateErrorNameRule: YagniRule = defineYagniRule({
  name: 'no-duplicate-error-name',
  meta: {
    type: 'problem',
    schema: [
      {
        type: 'object',
        properties: { scope: { enum: ['package', 'workspace'] } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require every failure class to have its own name string.' },
    messages: messagesOf('no-duplicate-error-name'),
  },
  defaultOptions: [{ scope: 'package' }],
  createOnce: () => ({}),
});
