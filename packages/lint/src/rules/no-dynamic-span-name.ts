import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Reports a span or op name that is built at run time instead of being a literal. */
export const noDynamicSpanNameRule: YagniRule = defineYagniRule({
  name: 'no-dynamic-span-name',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a span name that is built from a run-time value.' },
    messages: {
      dynamicSpanName:
        'A span name is built at run time, so cardinality explodes in the tracing backend. Fix: use a literal name and put ids in `attributes`.',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
