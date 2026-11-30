import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Option keys of `repeat` that end it. */
export const REPEAT_BOUND_KEYS: readonly string[] = ['times', 'until', 'while'];

/** Reports a `repeat` that has no bound and no signal (stub: empty visitor until GREEN, T-961). */
export const noUnboundedRepeatRule: YagniRule = defineYagniRule({
  name: 'no-unbounded-repeat',
  meta: {
    type: 'suggestion',
    schema: [],
    docs: { description: 'Report a repeat with no times, until or while bound and no signal.' },
    messages: {
      unboundedRepeat:
        '`repeat` has no `times` and no `until`, so only the signal can end it. Fix: Add a bound, or run it with a signal',
    },
  },
  defaultOptions: [],
  createOnce: () => ({}),
});
