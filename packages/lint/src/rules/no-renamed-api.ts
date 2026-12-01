import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { messagesOf } from '../catalogue.ts';

// RED stub (T-1503): registered so the catalogue and the presets compile, and reports nothing.
// T-1504 implements it over the table in `kit/renamed-api.ts`.
/** Rewrites a renamed public name of a better-effect package to its new name. */
export const noRenamedApiRule: YagniRule = defineYagniRule({
  name: 'no-renamed-api',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description: 'Report a public name that has been renamed and rewrite it.',
    },
    messages: messagesOf('no-renamed-api'),
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
