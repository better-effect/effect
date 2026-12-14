import { notImplemented } from '@better-effect/kernel';
import type { RuleMeta } from '@oxlint/plugins';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

const RULE_NAME = 'no-hand-rolled-cache';

const META: RuleMeta = Object.freeze({
  type: 'suggestion',
  schema: Object.freeze([]),
  docs: Object.freeze({
    description:
      'Report a hand-written time-to-live cache in an op; memo from @better-effect/cache does this.',
  }),
  messages: Object.freeze({}),
});

export const noHandRolledCacheRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, {
    meta: META,
    createOnce() {
      return notImplemented();
    },
  }),
);
