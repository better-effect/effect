import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const disableNeedsReasonRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'disable-needs-reason',
    meta: {
      type: 'problem',
      schema: [],
      docs: { description: 'Report a lint disable comment without a rule name or a reason.' },
      messages: {},
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
