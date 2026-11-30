import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** Numbers below this many milliseconds are reported as probably meant in seconds. */
export const DEFAULT_MIN_MS = 50;

/** Option keys whose number is a duration in milliseconds. */
export const MS_KEYS: readonly string[] = [
  'delay',
  'maxDelay',
  'max',
  'base',
  'ttl',
  'windowMs',
  'idleTtl',
  'maxWait',
  'abandonAfter',
  'releaseDeadline',
];

/** Options of `no-suspicious-duration`. */
export interface NoSuspiciousDurationOptions {
  /** Smallest number of milliseconds that is not suspicious; `0` accepts every number. */
  readonly minMs?: number;
}

/** Reports a small non-zero number in a milliseconds position (stub: empty visitor until GREEN, T-965). */
export const noSuspiciousDurationRule: YagniRule = defineYagniRule({
  name: 'no-suspicious-duration',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: { minMs: { type: 'number', minimum: 0 } },
        additionalProperties: false,
      },
    ],
    docs: {
      description: 'Report a small number passed as milliseconds that probably means seconds.',
    },
    messages: {
      suspiciousDuration:
        'A number under 50 is passed as milliseconds, which is almost always seconds. Fix: Write the value in ms, for example `30_000`',
      toMilliseconds:
        'The number reads as seconds. Fix: Replace it with the value in milliseconds, for example `30_000`',
    },
  },
  defaultOptions: [{ minMs: DEFAULT_MIN_MS }],
  createOnce: () => ({}),
});
