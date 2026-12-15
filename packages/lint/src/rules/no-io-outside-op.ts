import { notImplemented } from '@better-effect/kernel';
import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

export const noIoOutsideOpRule: YagniRule = Object.freeze(
  withEslintCreate(
    'no-io-outside-op',
    defineYagniRule({
      name: 'no-io-outside-op',
      meta: {
        type: 'problem',
        schema: [],
        docs: { description: 'Report a plain function that does I/O outside an op.' },
        messages: {},
      },
      defaultOptions: [],
      createOnce() {
        return notImplemented();
      },
    }),
  ),
);
