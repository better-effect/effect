import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_TIME_KEYS,
  EFFECT_DURATION_CALLS,
  noDurationStringRule,
} from '../../src/rules/no-duration-string.ts';

// The rule fixes grammar matches automatically (the literal becomes the millisecond number), so a fixed case
// carries the one-pass `output` (the harness adds each output as an idempotency case); text outside the grammar
// is reported with `output: null`. The feature shows each source without its import lines (stated in the
// Background and in the Given steps); every case prepends them (`head`) and the positions below are the feature's
// positions shifted by the head length. The option scenario runs through the ESLint `Linter`
// (`support/options.ts`). Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { memo, op, retry, scope, timeout } from '@better-effect/core';"];

type Pos = readonly [line: number, column: number];

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[no-duration-string] ${name}`, code: lines(...head, ...body) };
}

function invalid1(
  name: string,
  body: readonly string[],
  at: readonly Pos[],
  output: readonly string[] | null,
  extra: { readonly head?: readonly string[]; readonly options?: unknown[] } = {},
): InvalidCase {
  const head = extra.head ?? HEAD;
  return {
    name: `[no-duration-string] ${name}`,
    code: lines(...head, ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
    errors: at.map(([line, column]) => reportAt('durationString', head.length + line, column)),
    output: output === null ? null : lines(...head, ...output),
  };
}

const EFFECT = ["import { Effect, Schedule } from 'effect';"];

const valid: ValidCase[] = [
  valid1('numbers and expressions in time positions are valid', [
    'retry(a, { delay: 250 })',
    'retry(b, { delay: base * 2 })',
    'retry(c, { delay: delays.first })',
  ]),
  valid1('a duration-like string in an unrelated call is valid', [
    "log('5 seconds')",
    "const label = { title: '5 seconds' }",
  ]),
  valid1('a string under a key that is not a time key is valid', [
    "retry(call, { times: 3, reason: '5 seconds' })",
  ]),
  valid1(
    'a retry from another library is valid',
    ["retry(call, { delay: '5 seconds' })"],
    ["import { op } from '@better-effect/core';", "import { retry } from 'p-retry';"],
  ),
  valid1(
    'a local object named Effect is not the Effect module',
    ["Effect.sleep('5 seconds')"],
    ['const Effect = { sleep(text: string) { return text; } };'],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'the sleep of the op context takes milliseconds',
    ['op()(async ({ sleep }) => {', "  await sleep('5 seconds')", '})'],
    [[2, 15]],
    ['op()(async ({ sleep }) => {', '  await sleep(5_000)', '})'],
  ),
  invalid1(
    'the delay key of retry options',
    ["retry(call, { times: 3, delay: '250 millis' })"],
    [[1, 32]],
    ['retry(call, { times: 3, delay: 250 })'],
  ),
  invalid1(
    'ttl and abandonAfter keys',
    [
      "const m = memo(lookup, { key, ttl: '1 minute' })",
      "await scope(body, { onExit: 'abort', abandonAfter: '30 seconds' })",
    ],
    [
      [1, 36],
      [2, 52],
    ],
    [
      'const m = memo(lookup, { key, ttl: 60_000 })',
      "await scope(body, { onExit: 'abort', abandonAfter: 30_000 })",
    ],
  ),
  invalid1(
    'the second argument of timeout',
    ["const t = timeout(slowOp, '2 seconds')"],
    [[1, 27]],
    ['const t = timeout(slowOp, 2_000)'],
  ),
  invalid1(
    'units, decimals and spelling variants of the grammar',
    [
      "retry(a, { delay: '1.5 hours' })",
      "retry(b, { delay: '0.5 seconds' })",
      "retry(c, { delay: '10seconds' })",
      "retry(d, { delay: '2 days' })",
      "retry(e, { delay: '500 micros' })",
      "retry(f, { delay: '1 week' })",
      "retry(g, { delay: 'Infinity' })",
    ],
    [
      [1, 19],
      [2, 19],
      [3, 19],
      [4, 19],
      [5, 19],
      [6, 19],
      [7, 19],
    ],
    [
      'retry(a, { delay: 5_400_000 })',
      'retry(b, { delay: 500 })',
      'retry(c, { delay: 10_000 })',
      'retry(d, { delay: 172_800_000 })',
      'retry(e, { delay: 0.5 })',
      'retry(f, { delay: 604_800_000 })',
      'retry(g, { delay: Infinity })',
    ],
  ),
  invalid1(
    'a template literal without substitution is replaced too',
    ['retry(call, { delay: `3 seconds` })'],
    [[1, 22]],
    ['retry(call, { delay: 3_000 })'],
  ),
  invalid1(
    'leftover Effect calls are fixed with the same number',
    ["const a = Effect.sleep('5 seconds')", "const b = Schedule.spaced('1 second')"],
    [
      [1, 24],
      [2, 27],
    ],
    ['const a = Effect.sleep(5_000)', 'const b = Schedule.spaced(1_000)'],
    { head: EFFECT },
  ),
  invalid1(
    'a compound or unknown text is reported without a fix',
    ["retry(a, { delay: '1 hour 30 minutes' })", "retry(b, { delay: 'soon' })"],
    [
      [1, 19],
      [2, 19],
    ],
    null,
  ),
  invalid1(
    'the timeKeys option replaces the default keys',
    ["retry(call, { delay: '5 seconds', pause: '2 seconds' })"],
    [[1, 42]],
    ["retry(call, { delay: '5 seconds', pause: 2_000 })"],
    { options: [{ timeKeys: ['pause'] }] },
  ),
  invalid1(
    'the fix is idempotent',
    ["retry(call, { delay: '5 seconds' })"],
    [[1, 22]],
    ['retry(call, { delay: 5_000 })'],
  ),
  invalid1(
    'identical reports and output on all hosts, no type information',
    ["retry(call, { delay: '2 seconds' })"],
    [[1, 22]],
    ['retry(call, { delay: 2_000 })'],
  ),
];

runRuleCases(
  'no-duration-string',
  noDurationStringRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-duration-string options', () => {
  it('[no-duration-string] the exported defaults are the documented ones', () => {
    expect(DEFAULT_TIME_KEYS).toStrictEqual(['delay', 'ttl', 'abandonAfter', 'max']);
    expect(EFFECT_DURATION_CALLS).toStrictEqual([
      'Effect.sleep',
      'Effect.timeout',
      'Effect.timeoutFail',
      'Effect.timeoutTo',
      'Effect.delay',
      'Schedule.spaced',
      'Schedule.fixed',
      'Schedule.windowed',
      'Schedule.exponential',
    ]);
  });

  it('[no-duration-string] a valid option value is accepted', () => {
    expect(
      acceptsOptions('no-duration-string', noDurationStringRule, [{ timeKeys: ['pause'] }]),
    ).toBe(true);
  });

  it('[no-duration-string] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('no-duration-string', noDurationStringRule, [{ timeKeys: 'delay' }]),
    ).toBe(false);
  });
});
