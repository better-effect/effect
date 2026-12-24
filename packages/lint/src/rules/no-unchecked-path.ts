import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import { messagesOf } from '../catalogue.ts';

const RULE_NAME = 'no-unchecked-path';

export const noUncheckedPathRule: YagniRule = Object.freeze(
  withEslintCreate(
    RULE_NAME,
    defineYagniRule({
      name: RULE_NAME,
      meta: {
        type: 'problem',
        schema: [],
        docs: { description: 'Report a user-supplied value that reaches a path argument of fs.' },
        messages: messagesOf(RULE_NAME),
      },
      defaultOptions: [],
      createOnce() {
        return notImplemented();
      },
    }),
  ),
);
