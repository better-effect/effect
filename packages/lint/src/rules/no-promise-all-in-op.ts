import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports `Promise.all`, `allSettled`, `race` and `any` inside an op (stub: the visitor is empty until GREEN, T-919). */
export const noPromiseAllInOpRule: YagniRule = defineYagniRule({
  name: 'no-promise-all-in-op',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Report a `Promise` combinator inside an op body; use the core combinators.',
    },
    messages: {
      promiseCombinator:
        '`Promise.all`, `allSettled`, `race` or `any` inside an op leaves losers running and loses typed failures. Fix: Use `await use(all([...]))` (or `allSettled`, `race`, `any`).',
      useCombinator:
        'Run the ops through the core combinator instead of the `Promise` one. Fix: Replace the call with `use(<combinator>([...]))` of the matching core combinator.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
