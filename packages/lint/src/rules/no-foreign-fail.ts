import { messagesOf } from '../catalogue.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noForeignFailRule: YagniRule = defineYagniRule({
  name: 'no-foreign-fail',
  meta: {
    type: 'problem',
    schema: [],
    docs: { description: 'Report a fail call taken from an enclosing op inside a sub-op.' },
    messages: messagesOf('no-foreign-fail'),
  },
  defaultOptions: [],
  createOnce: (context) => {
    throw notImplemented(context);
  },
});
