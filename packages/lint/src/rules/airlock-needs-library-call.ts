import { notImplemented } from '@better-effect/kernel';
import type { YagniRule } from '../kit/create-rule.ts';
import { withEslintCreate } from '../kit/with-eslint-create.ts';

const RULE_NAME = 'airlock-needs-library-call';

export const THROWING_PLATFORM_CALLS: readonly string[] = Object.freeze([
  'JSON.parse',
  'new RegExp',
  'new URL',
  'structuredClone',
  'atob',
  'decodeURI',
  'decodeURIComponent',
  'fetch',
  'crypto.*',
]);

export const airlockNeedsLibraryCallRule: YagniRule = Object.freeze(
  withEslintCreate(RULE_NAME, {
    meta: { type: 'problem' },
    createOnce() {
      return notImplemented();
    },
  }),
);
