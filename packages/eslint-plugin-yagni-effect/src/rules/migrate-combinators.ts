import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites data-first value combinators and constructors (map, tap, succeed, ...) outside generators. */
export const migrateCombinatorsRule: YagniRule = defineYagniRule({
  name: 'migrate-combinators',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect value combinators with better-effect combinators and ops.',
      url: guideUrl('combinators'),
    },
    messages: {
      autoCombinator:
        'Replace this Effect combinator with its better-effect form; see `#combinators`.',
      suggestCombinator: 'This combinator can be rewritten into an op; see `#combinators`.',
      rewriteCombinator: 'Rewrite this combinator into an op.',
      manualFlatMap:
        '`flatMap` has no automatic migration: write a body with `use`; see `#combinators`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
