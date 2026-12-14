import { notImplemented } from '@better-effect/kernel';
import type { RuleMeta } from '@oxlint/plugins';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

const RULE_NAME = 'no-wire-deps';

const META: RuleMeta = Object.freeze({
  type: 'problem',
  fixable: 'code',
  schema: Object.freeze([]),
  docs: Object.freeze({
    description: 'Report a read of .deps on the result of wire(); the wiring is the op.',
  }),
  messages: Object.freeze({}),
});

export const noWireDepsRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, {
    meta: META,
    createOnce() {
      return notImplemented();
    },
  }),
);
