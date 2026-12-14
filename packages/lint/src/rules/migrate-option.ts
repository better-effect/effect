import type { VisitorWithHooks } from '@oxlint/plugins';
import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';
import { guideUrl } from '../mapping.ts';

function createVisitors(): VisitorWithHooks {
  return notImplemented();
}

export const migrateOptionRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-option',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: {
        description: 'Replace Effect Option with T | undefined, or with a some/none data union.',
        url: guideUrl('rule-migrate-option'),
      },
      messages: messagesOf('migrate-option'),
    },
    defaultOptions: [],
    createOnce: createVisitors,
  }),
);
