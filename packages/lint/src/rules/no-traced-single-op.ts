import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noTracedSingleOpRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-traced-single-op',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Report the span helper around one named op, which already has a span.',
      },
      messages: {},
    },
    defaultOptions: [],
    createOnce: () => notImplemented(),
  }),
);
