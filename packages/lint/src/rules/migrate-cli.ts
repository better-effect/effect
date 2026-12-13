import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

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
    createOnce: () => ({
      'Program:exit'(): void {
        return notImplemented();
      },
    }),
  }),
);
