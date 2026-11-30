import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Default of the `timeKeys` option: option keys of better-effect calls that hold a duration in milliseconds. */
export const DEFAULT_TIME_KEYS: readonly string[] = ['delay', 'ttl', 'abandonAfter', 'max'];

/** Leftover Effect member calls whose string arguments are durations. */
export const EFFECT_DURATION_CALLS: readonly string[] = [
  'Effect.sleep',
  'Effect.timeout',
  'Effect.timeoutFail',
  'Effect.timeoutTo',
  'Effect.delay',
  'Schedule.spaced',
  'Schedule.fixed',
  'Schedule.windowed',
  'Schedule.exponential',
];

/**
 * Red stub (T-815 RED-SPEC): the rule module exists so its spec compiles and runs; it reports nothing until
 * the GREEN task writes the implementation. It is not registered in `index.ts` yet (GREEN registers it together
 * with its catalogue row).
 */
export const noDurationStringRule: YagniRule = defineYagniRule({
  name: 'no-duration-string',
  meta: {
    type: 'problem',
    fixable: 'code',
    schema: [
      {
        type: 'object',
        properties: { timeKeys: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report durations written as strings; durations are plain milliseconds.' },
    messages: {
      durationString:
        'A duration is written as a string such as `"5 seconds"`, but durations are plain milliseconds. Fix: Write the number of milliseconds, for example `5_000`.',
    },
  },
  defaultOptions: [{ timeKeys: DEFAULT_TIME_KEYS }],
  createOnce: () => ({}),
});
