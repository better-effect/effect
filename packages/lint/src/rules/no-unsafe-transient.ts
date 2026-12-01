import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

/**
 * RED stub of T-1523 (DL-95 Q-LT-31): the rule `airlock-transient-safe` under its new id. It reports nothing until
 * the GREEN moves the behaviour of `airlock-transient-safe.ts` here.
 */
export const noUnsafeTransientRule: YagniRule = defineYagniRule({
  name: 'no-unsafe-transient',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Require every airlock `transient` entry to be repeat-safe.' },
    messages: messagesOf('no-unsafe-transient'),
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
