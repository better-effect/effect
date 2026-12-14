import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

export const noHandRolledRetryRule: YagniRule = defineYagniRule({
  name: 'no-hand-rolled-retry',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a hand-written retry loop or sleep.' },
    messages: messagesOf('no-hand-rolled-retry'),
  },
  defaultOptions: [],
  createOnce() {
    return notImplemented();
  },
});
