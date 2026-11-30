import { defineYagniRule } from '../kit/create-rule.ts';
import type { YagniRule } from '../kit/create-rule.ts';

/** The ambient time and random sources the rule reports inside an op body. */
export const AMBIENT_SOURCES = [
  'Date.now',
  'new Date',
  'setTimeout',
  'setInterval',
  'Math.random',
] as const;

/** One ambient source name. */
export type AmbientSource = (typeof AMBIENT_SOURCES)[number];

/** Options of `no-ambient-clock`. */
export interface NoAmbientClockOptions {
  /** The sources to report; a custom list replaces the default (all). */
  readonly sources?: readonly AmbientSource[];
}

/** Reports ambient clock, timer and random use inside an op body (stub: empty visitor until GREEN, T-967). */
export const noAmbientClockRule: YagniRule = defineYagniRule({
  name: 'no-ambient-clock',
  meta: {
    type: 'suggestion',
    hasSuggestions: true,
    schema: [
      {
        type: 'object',
        properties: {
          sources: { type: 'array', items: { enum: [...AMBIENT_SOURCES] } },
        },
        additionalProperties: false,
      },
    ],
    docs: { description: 'Report Date.now, new Date, timers and Math.random inside an op body.' },
    messages: {
      ambientClock:
        '`Date.now`, `new Date`, `setTimeout`, `setInterval` or `Math.random` inside an op cannot be controlled in tests. Fix: Use `now()`, `await sleep(ms)` or `random()` from the op context',
      useNow:
        'The op context has a clock that tests can control. Fix: Use `now()` from the op context',
      useRandom:
        'The op context has a random source that tests can seed. Fix: Use `random()` from the op context',
    },
  },
  defaultOptions: [{ sources: AMBIENT_SOURCES }],
  createOnce: () => ({}),
});
