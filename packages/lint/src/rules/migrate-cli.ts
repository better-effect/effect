import { notImplemented } from '@better-effect/kernel';
import type { VisitorWithHooks } from '@oxlint/plugins';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

function createVisitors(): VisitorWithHooks {
  return notImplemented();
}

export const migrateCliRule: YagniRule = Object.freeze(
  defineYagniRule({
    name: 'migrate-cli',
    meta: {
      type: 'problem',
      fixable: 'code',
      schema: [],
      docs: { description: 'Replace an Effect command tree with citty commands.' },
      messages: { autoCliTree: 'autoCliTree', fallbackCliTree: '{{use}}' },
    },
    defaultOptions: [],
    createOnce: createVisitors,
  }),
);
