import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noRedundantSpanRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-redundant-span',
    meta: {
      type: 'suggestion',
      fixable: 'code',
      hasSuggestions: true,
      schema: [],
      docs: {
        description: 'Report the span helper around one named op, which already has a span.',
      },
      messages: { redundantSpan: 'not implemented' },
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
