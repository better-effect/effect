import { notImplemented } from '@better-effect/kernel';
import { withEslintCreate } from '../kit/with-eslint-create.ts';
import type { YagniRule } from '../kit/create-rule.ts';

export const noUnwrapAsThrowRule: YagniRule = Object.freeze(
  withEslintCreate('no-unwrap-as-throw', {
    meta: {
      type: 'problem',
      fixable: 'code',
      hasSuggestions: true,
      schema: [],
    },
    createOnce() {
      return notImplemented();
    },
  }),
);
