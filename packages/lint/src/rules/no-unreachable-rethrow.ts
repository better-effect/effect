import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

export const noUnreachableRethrowRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-unreachable-rethrow',
    meta: {
      type: 'problem',
      hasSuggestions: true,
      schema: [],
      docs: { description: 'Report unreachable used to rethrow a result that is not ok.' },
      messages: messagesOf('no-unreachable-rethrow'),
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
