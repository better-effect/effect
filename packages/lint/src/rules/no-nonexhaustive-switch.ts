import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/**
 * RED stub of T-1523 (DL-95 Q-LT-23): the rule `no-nonexhaustive-tag-switch` under its new id. It reports nothing
 * until the GREEN moves the behaviour of `no-nonexhaustive-tag-switch.ts` here.
 */
export const noNonexhaustiveSwitchRule: YagniRule = defineYagniRule({
  name: 'no-nonexhaustive-switch',
  meta: {
    type: 'suggestion',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { keys: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: {
      description:
        'Require a `switch` on an error name or a `kind` to end in an exhaustive default.',
    },
    messages: messagesOf('no-nonexhaustive-switch'),
  },
  defaultOptions: [{ keys: ['name', 'kind'] }],
  createOnce: () => ({}),
});
