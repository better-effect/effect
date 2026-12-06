import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { durationToMs } from '../../src/kit/duration.ts';
import { collectEffectBindings } from '../../src/kit/effect-bindings.ts';
import { migrateCacheRule } from '../../src/rules/migrate-cache.ts';
import { migrateConcurrencyRule } from '../../src/rules/migrate-concurrency.ts';
import { migrateGenRule } from '../../src/rules/migrate-gen.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { parse } from '../support/parse.ts';

const HEADER = "import { Cache, Duration, Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

/** Milliseconds text of `expression`, or undefined when it has no conversion. */
function convert(expression: string): string | undefined {
  const parsed = parse(withHeader(`const d = ${expression};`));
  const bindings = collectEffectBindings(parsed.program);
  const declaration = parsed.program.body[1];
  assert(declaration?.type === 'VariableDeclaration', 'the second statement is no declaration');
  const init = declaration.declarations[0]?.init;
  if (init === undefined || init === null) throw new Error('no initializer');
  return durationToMs(init, bindings, parsed.sourceCode);
}

/** A fallback: one report of `messageId` and no fix. */
const fallback = (name: string, code: string, messageId: string): InvalidCase => ({
  name: `[T-1380] ${name}`,
  code: withHeader(code),
  errors: [report(messageId)],
  output: null,
});

describe('[T-1380] durationToMs', () => {
  it('converts a constructor with one plain argument', () => {
    expect(convert('Duration.seconds(n)')).toBe('n * 1_000');
  });

  const rejected: readonly string[] = [
    'Duration.seconds(...a)',
    'Duration.millis(...a)',
    'Duration.minutes()',
    'Duration.seconds(1, 2)',
  ];
  for (const input of rejected) {
    it(`has no conversion for ${input}`, () => {
      expect(convert(input)).toBeUndefined();
    });
  }

  it('does not unpack a spread of an array literal and does not throw', () => {
    expect(() => convert('Duration.hours(...[1])')).not.toThrow();
    expect(convert('Duration.hours(...[1])')).toBeUndefined();
  });
});

runRuleCases(
  'migrate-concurrency',
  migrateConcurrencyRule,
  {
    valid: [],
    invalid: [
      fallback(
        'a timeout with a spread duration is a fallback',
        'Effect.timeout(x, Duration.seconds(...a));',
        'fallbackTimeoutShape',
      ),
      fallback(
        'a timeoutOrElse with a spread duration option is a fallback',
        'Effect.timeoutOrElse(x, { duration: Duration.seconds(...a), orElse: () => Effect.succeed(null) });',
        'fallbackTimeoutShape',
      ),
      fallback(
        'a timeout with a duration of no argument is a fallback',
        'Effect.timeout(x, Duration.seconds());',
        'fallbackTimeoutShape',
      ),
      {
        name: '[T-1380] a timeout with one plain duration argument is still rewritten',
        code: withHeader('Effect.timeout(x, Duration.seconds(n));'),
        errors: [report('autoTimeout')],
        output: withHeader('timeout(x, n * 1_000);'),
      },
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  {
    valid: [],
    invalid: [
      fallback(
        'a spaced schedule of a spread duration is a fallback',
        'Effect.retry(x, { times: 1, schedule: Schedule.spaced(Duration.seconds(...a)) });',
        'fallbackDuration',
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'migrate-cache',
  migrateCacheRule,
  {
    valid: [],
    invalid: [
      fallback(
        'a constant time to live of a spread duration is a fallback',
        'const c = Cache.make({ lookup: fetchItem, timeToLive: Duration.seconds(...a) });',
        'fallbackTtl',
      ),
      fallback(
        'a time-to-live callback returning a spread duration is a fallback',
        'const c = Cache.make({ lookup: fetchItem, timeToLive: (exit) => Duration.seconds(...a) });',
        'fallbackTtl',
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);

runRuleCases(
  'migrate-gen',
  migrateGenRule,
  {
    valid: [],
    invalid: [
      fallback(
        'a sleep of a spread duration in a generator is a fallback',
        'const nap = Effect.gen(function* () { yield* Effect.sleep(Duration.seconds(...a)); });',
        'fallbackYield',
      ),
    ],
  },
  { hosts: ['eslint', 'oxlint'] },
);
