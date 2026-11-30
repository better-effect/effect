import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Options of `no-instanceof-failure`. */
export interface NoInstanceofFailureOptions {
  /** Extra identifiers treated as failure classes (reported without fix, their tag is unknown). */
  readonly failureClasses: readonly string[];
}

/** Default of `failureClasses`. */
export const DEFAULT_FAILURE_CLASSES: readonly string[] = [];

/** Default options (stub: the visitor is empty until GREEN, T-907). */
export const DEFAULT_NO_INSTANCEOF_FAILURE_OPTIONS: NoInstanceofFailureOptions = {
  failureClasses: DEFAULT_FAILURE_CLASSES,
};

/** Reports `instanceof` on a failure class and rewrites it to a tag comparison when that is certain to compile. */
export const noInstanceofFailureRule: YagniRule = defineYagniRule({
  name: 'no-instanceof-failure',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { failureClasses: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Compare failures by tag instead of with instanceof.' },
    messages: {
      instanceofFailure:
        "`instanceof` on a tagged failure breaks when the failure crossed a process or a second package copy. Fix: compare `e._tag === 'Name'`.",
    },
  },
  defaultOptions: [DEFAULT_NO_INSTANCEOF_FAILURE_OPTIONS],
  createOnce: () => ({}),
});
