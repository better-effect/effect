import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

export const noSettledAsCatchRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-settled-as-catch',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report `Promise.allSettled` with one item, used as a `catch`.' },
      messages: messagesOf('no-settled-as-catch'),
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
