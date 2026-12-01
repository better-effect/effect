import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Message of the alias: the rule is gone, the core rule `no-empty` replaces it. */
const REMOVED =
  'The rule `no-empty-catch` was removed. Fix: configure the core rule `no-empty` with `allowEmptyCatch: false` and drop `@better-effect/no-empty-catch` from the config';

/** Deprecated alias of the removed rule `no-empty-catch`: reports one `removed` message per file and judges nothing. */
export const noEmptyCatchAliasRule: YagniRule = defineYagniRule({
  name: 'no-empty-catch',
  meta: {
    type: 'problem',
    deprecated: true,
    // The legacy top-level field is what the host harness and older ESLint read; the object form is not understood everywhere.
    // eslint-disable-next-line @typescript-eslint/no-deprecated
    replacedBy: ['no-empty'],
    schema: [],
    docs: { description: 'Removed in favour of the core rule no-empty (allowEmptyCatch: false).' },
    messages: { removed: REMOVED },
  },
  defaultOptions: [],
  createOnce: (context) => ({
    Program(node): void {
      context.report({ node, messageId: 'removed' });
    },
  }),
});
