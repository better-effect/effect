import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { FAILURE_TAG_KEYS } from '../kit/failure-tag.ts';

/** Options of `no-nonexhaustive-tag-switch`. */
export interface NoNonexhaustiveTagSwitchOptions {
  /** Discriminant member names whose `switch` must end in an exhaustive default. */
  readonly keys: readonly string[];
}

/** Default of `keys`: the failure tag keys (DL-58 flips them in one place) and the result `kind`. */
export const DEFAULT_TAG_SWITCH_KEYS: readonly string[] = [...FAILURE_TAG_KEYS, 'kind'];

/** Default options (stub: the visitor is empty until GREEN, T-903). */
export const DEFAULT_NO_NONEXHAUSTIVE_TAG_SWITCH_OPTIONS: NoNonexhaustiveTagSwitchOptions = {
  keys: DEFAULT_TAG_SWITCH_KEYS,
};

/** Reports a `switch` on a failure tag or a result `kind` that has no exhaustive default. */
export const noNonexhaustiveTagSwitchRule: YagniRule = defineYagniRule({
  name: 'no-nonexhaustive-tag-switch',
  meta: {
    type: 'suggestion',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { keys: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Require an exhaustive default in a switch on a failure tag or a kind.' },
    messages: {
      nonExhaustiveSwitch:
        'A `switch` on `_tag` or `kind` has no exhaustive default, so a new failure falls through silently. Fix: add `default: return x satisfies never;`.',
    },
  },
  defaultOptions: [DEFAULT_NO_NONEXHAUSTIVE_TAG_SWITCH_OPTIONS],
  createOnce: () => ({}),
});
