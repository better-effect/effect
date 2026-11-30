import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a type alias that is a union of plain data objects discriminated by the failure tag (typed, stub until GREEN, T-909). */
export const noTagOnDataRule: YagniRule = defineYagniRule({
  name: 'no-tag-on-data',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Keep the failure tag for failures; use kind for data unions.' },
    messages: {
      tagOnData:
        'A `_tag` union is used for plain data, but `_tag` is for failures. Fix: use a `kind` field for data unions.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
