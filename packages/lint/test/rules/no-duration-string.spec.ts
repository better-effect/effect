/*
# yagni-effect/no-duration-string

Enforcer rule, phase 3 (catalogue CK-05, migration-automatic P-08 / MR-04; DV-20, SP-06). Effect accepts durations as text (`'5 seconds'`); better-effect takes plain numbers of milliseconds everywhere (`delay: 250`, `sleep(5_000)`, `ttl: 60_000`). The migration rule `migrate-time` folds duration constructors and strings it understands; this rule is the safety net for leftovers and the guard for new code, and it fixes the strings that follow the duration text grammar of the kit (`packages/lint/src/kit/duration-grammar.ts`).

Rule contract:
- Severity `error` (catalogue row `no-duration-string`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `fix` (automatic) for grammar matches, report-only otherwise.
- Message id `durationString`, reported on the string literal (or no-substitution template literal) that stands in a time position. Text (catalogue): "A duration is written as a string such as `\"5 seconds\"`, but durations are plain milliseconds. Fix: Write the number of milliseconds, for example `5_000`".
- Time positions (a string there is always wrong, whatever its text):
  - better-effect options: an object-literal argument of a call whose callee is imported from `@better-effect/*` and that has a property whose key is in `timeKeys` (option, exported default `DEFAULT_TIME_KEYS = ['delay', 'ttl', 'abandonAfter', 'max']`; a custom array replaces the default); the property value is checked;
  - better-effect positional: the first argument of `sleep(...)`, where `sleep` is imported from `@better-effect/*` or is a destructured binding of the op context parameter; the second argument of `timeout(op, ...)` imported from `@better-effect/*`;
  - leftover Effect calls: any string-literal argument of a member call listed in `EFFECT_DURATION_CALLS = ['Effect.sleep', 'Effect.timeout', 'Effect.timeoutFail', 'Effect.timeoutTo', 'Effect.delay', 'Schedule.spaced', 'Schedule.fixed', 'Schedule.windowed', 'Schedule.exponential']`, where `Effect` / `Schedule` are imported from `effect` or `effect/*` (aliases followed).
- Fix: when the text matches the grammar `<number>[ ]<unit>[s]` with unit `nano`, `micro`, `milli`, `second`, `minute`, `hour`, `day`, `week` (decimals allowed, singular or plural), or is `Infinity`, the literal is replaced by the millisecond number in source form: integers from 1000 get `_` thousands separators (`5_000`), smaller ones and non-integers are plain (`250`, `0.5`), `Infinity` stays `Infinity`. Text outside the grammar (compound `'1 hour 30 minutes'`, unknown words) is reported without a fix.
- Not reported: numbers and expressions in time positions, a string literal in any other position, a call whose callee is not imported from the modules above, and a property key outside `timeKeys`.

```gherkin
@rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20 @SP-06 @enforcer
Feature: yagni-effect/no-duration-string

  Background:
    Given the rule "yagni-effect/no-duration-string" is enabled at severity error
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op", "retry", "timeout" and "scope" are imported from "@better-effect/core"

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: the sleep of the op context takes milliseconds
    Given the source
      """ts
      op()(async ({ sleep }) => {
        await sleep('5 seconds')
      })
      """
    When the rule runs with --fix
    Then it reports durationString at 2:15 covering "'5 seconds'"
    And the output is
      """ts
      op()(async ({ sleep }) => {
        await sleep(5_000)
      })
      """

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: the delay key of retry options
    Given the source
      """ts
      retry(call, { times: 3, delay: '250 millis' })
      """
    When the rule runs with --fix
    Then it reports durationString at 1:32 covering "'250 millis'"
    And the output is
      """ts
      retry(call, { times: 3, delay: 250 })
      """

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: ttl and abandonAfter keys
    Given "memo" is imported from "@better-effect/core"
    And the source
      """ts
      const m = memo(lookup, { key, ttl: '1 minute' })
      await scope(body, { onExit: 'abort', abandonAfter: '30 seconds' })
      """
    When the rule runs with --fix
    Then it reports durationString at 1:36 covering "'1 minute'"
    And it reports durationString at 2:52 covering "'30 seconds'"
    And the output is
      """ts
      const m = memo(lookup, { key, ttl: 60_000 })
      await scope(body, { onExit: 'abort', abandonAfter: 30_000 })
      """

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: the second argument of timeout
    Given the source
      """ts
      const t = timeout(slowOp, '2 seconds')
      """
    When the rule runs with --fix
    Then it reports durationString at 1:27 covering "'2 seconds'"
    And the output is
      """ts
      const t = timeout(slowOp, 2_000)
      """

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @SP-06
  Scenario: units, decimals and spelling variants of the grammar
    Given the source
      """ts
      retry(a, { delay: '1.5 hours' })
      retry(b, { delay: '0.5 seconds' })
      retry(c, { delay: '10seconds' })
      retry(d, { delay: '2 days' })
      retry(e, { delay: '500 micros' })
      retry(f, { delay: '1 week' })
      retry(g, { delay: 'Infinity' })
      """
    When the rule runs with --fix
    Then it reports durationString on each of the seven literals
    And the output is
      """ts
      retry(a, { delay: 5_400_000 })
      retry(b, { delay: 500 })
      retry(c, { delay: 10_000 })
      retry(d, { delay: 172_800_000 })
      retry(e, { delay: 0.5 })
      retry(f, { delay: 604_800_000 })
      retry(g, { delay: Infinity })
      """

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: a template literal without substitution is replaced too
    Given the source
      """ts
      retry(call, { delay: `3 seconds` })
      """
    When the rule runs with --fix
    Then it reports durationString at 1:22 covering "`3 seconds`"
    And the output is
      """ts
      retry(call, { delay: 3_000 })
      """

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: leftover Effect calls are fixed with the same number
    Given "Effect" and "Schedule" are imported from "effect"
    And the source
      """ts
      const a = Effect.sleep('5 seconds')
      const b = Schedule.spaced('1 second')
      """
    When the rule runs with --fix
    Then it reports durationString at 1:24 covering "'5 seconds'"
    And it reports durationString at 2:27 covering "'1 second'"
    And the output is
      """ts
      const a = Effect.sleep(5_000)
      const b = Schedule.spaced(1_000)
      """

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: a compound or unknown text is reported without a fix
    Given the source
      """ts
      retry(a, { delay: '1 hour 30 minutes' })
      retry(b, { delay: 'soon' })
      """
    When the rule runs with --fix
    Then it reports durationString at 1:19 covering "'1 hour 30 minutes'"
    And it reports durationString at 2:19 covering "'soon'"
    And the output equals the source
    And no suggestion is offered

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05
  Scenario: numbers and expressions in time positions are valid
    Given the source
      """ts
      retry(a, { delay: 250 })
      retry(b, { delay: base * 2 })
      retry(c, { delay: delays.first })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05
  Scenario: a duration-like string in an unrelated call is valid
    Given the source
      """ts
      log('5 seconds')
      const label = { title: '5 seconds' }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05
  Scenario: a string under a key that is not a time key is valid
    Given the source
      """ts
      retry(call, { times: 3, reason: '5 seconds' })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05
  Scenario: a retry from another library is valid
    Given "retry" is imported from "p-retry"
    And the source
      """ts
      retry(call, { delay: '5 seconds' })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05
  Scenario: a local object named Effect is not the Effect module
    Given "Effect" is a local object and not imported from "effect"
    And the source
      """ts
      Effect.sleep('5 seconds')
      """
    When the rule runs
    Then it reports nothing

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: the timeKeys option replaces the default keys
    Given the rule option { timeKeys: ['pause'] }
    And the source
      """ts
      retry(call, { delay: '5 seconds', pause: '2 seconds' })
      """
    When the rule runs with --fix
    Then it reports durationString at 1:42 covering "'2 seconds'"
    And it does not report the delay literal
    And the output is
      """ts
      retry(call, { delay: '5 seconds', pause: 2_000 })
      """

  @fix:none @rule:no-duration-string @phase3 @catalogue:CK-05
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { timeKeys: 'delay' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: the fix is idempotent
    Given the source
      """ts
      retry(call, { delay: '5 seconds' })
      """
    When the rule runs with --fix and runs again on the output
    Then the second run reports nothing
    And the second --fix run changes nothing

  @fix:auto @rule:no-duration-string @phase3 @catalogue:CK-05 @DV-20
  Scenario: identical reports and output on all hosts, no type information
    Given the source
      """ts
      retry(call, { delay: '5 seconds' })
      """
    When the rule runs with --fix on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports durationString at 1:22 covering "'5 seconds'" with the same message text
    And every host produces the same fixed output "retry(call, { delay: 5_000 })"
    And no host crashes or needs type information

Unit tests are generated from this BDD description.
*/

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
    expect(DEFAULT_TIME_KEYS).toEqual(['delay', 'ttl', 'abandonAfter', 'max']);
    expect(EFFECT_DURATION_CALLS).toEqual([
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
