import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noManualCauseRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'no-manual-cause',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: { description: 'Report manual reads of a failed Result.' },
      messages: { manualCause: 'Read the cause of {{result}}.' },
    },
    defaultOptions: [],
    createOnce() {
      return notImplemented();
    },
  }),
);
