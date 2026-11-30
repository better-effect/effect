import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Asks the author to confirm every core `race` call (stub: the visitor is empty until GREEN, T-933). */
export const raceSemanticsRule: YagniRule = defineYagniRule({
  name: 'race-semantics',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: {
      description:
        'Report core `race`, which means first to settle, where Effect code meant first success.',
    },
    messages: {
      raceSemantics:
        '`race` here means the first to settle; in code that came from Effect it meant the first to succeed. Fix: Use `any` for the first success; keep `race` only where the first to settle is meant.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
