import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites Effect `retry` and `repeat` with `Schedule` into better-effect `retry` and `repeat` options. */
export const migrateScheduleRule: YagniRule = defineYagniRule({
  name: 'migrate-schedule',
  meta: {
    type: 'problem',
    fixable: 'code',
    hasSuggestions: true,
    schema: [],
    docs: {
      description: 'Replace Effect retry and repeat with Schedule by retry and repeat options.',
      url: guideUrl('retry'),
    },
    messages: {
      autoRetry: 'Replace this call with `retry(op, { times, delay })`; see `#retry`.',
      autoRepeat: 'Replace this call with `repeat(op, { times, delay })`; see `#retry`.',
      suggestRetryOnValue:
        'Retry on the value with `retryIf` instead of a fake error; see `#retry-on-value`.',
      retryOnValue: 'Turn the check into `retryIf` on the value.',
      manualSchedule: 'This schedule has no automatic migration; see `#retry`.',
      manualRetryUnbounded:
        'Effect retries forever here, better-effect requires a bound; see `#retry`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
