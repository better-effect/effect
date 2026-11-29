import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';
import { guideUrl } from '../mapping.ts';

function notImplemented(): never {
  throw new Error('not implemented');
}

/** Rewrites Duration and Clock usage to plain milliseconds and op context members. */
export const migrateTimeRule: YagniRule = defineYagniRule({
  name: 'migrate-time',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [],
    docs: {
      description:
        'Replace Effect durations and clock access with milliseconds and op context members.',
      url: guideUrl('time'),
    },
    messages: {
      autoDuration: 'A duration is a plain number of milliseconds; see `#time`.',
      autoDurationType: 'The type `Duration.Duration` becomes `number`; see `#time`.',
      autoSleep: 'Sleep through the op context `sleep(ms)`; see `#time`.',
      autoClock: 'Read the time through the op context `now()`; see `#time`.',
      manualClock: 'Pass `{ clock }` in the run context instead; see `#time`.',
      manualDuration:
        'This duration cannot be converted to milliseconds automatically; see `#time`.',
    },
  },
  defaultOptions: [],
  createOnce: () => notImplemented(),
});
