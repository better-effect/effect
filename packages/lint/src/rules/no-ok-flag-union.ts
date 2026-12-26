import { notImplemented } from '@better-effect/kernel';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

const RULE_NAME = 'no-ok-flag-union';

export const noOkFlagUnionRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, {
    meta: { type: 'suggestion', schema: [], messages: { okFlagUnion: RULE_NAME } },
    createOnce() {
      return notImplemented();
    },
  }),
);
