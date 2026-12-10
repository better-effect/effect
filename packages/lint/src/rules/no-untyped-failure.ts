import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

export const noUntypedFailureRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-untyped-failure',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report an op whose declared failure type is unknown or any.' },
      messages: messagesOf('no-untyped-failure'),
    },
    defaultOptions: [],
    createOnce: () => notImplemented(),
  }),
);
