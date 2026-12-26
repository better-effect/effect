import { notImplemented } from '@better-effect/kernel';
import { messagesOf } from '../catalogue.ts';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noUnboundedRetryRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unbounded-retry',
    meta: {
      type: 'suggestion',
      schema: [],
      docs: { description: 'Report a retry with times: Infinity outside deprecated code.' },
      messages: messagesOf('no-unbounded-retry'),
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
