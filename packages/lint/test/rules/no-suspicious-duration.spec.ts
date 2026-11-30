/*
# @better-effect/no-suspicious-duration

Enforcer rule, backlog batch D (plan row #16, QG-14, D-21, S-core-44, S-schedule-04; task T-964). better-effect durations are plain numbers of milliseconds everywhere (`sleep(5_000)`, `delay: 250`, `ttl: 60_000`). People who come from a duration type or from seconds-based APIs write `timeout(op, 30)` meaning thirty seconds and get thirty milliseconds, a bug that no type checker sees. A literal that is small but not zero, in a position that takes milliseconds, is almost always seconds. `no-duration-string` (error) catches strings in the same positions and keeps its own position list; this rule keeps its own too (consolidation follow-up T-994).

Rule contract:
- Severity `warn` (catalogue row `no-suspicious-duration`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `suggestion`, never autofix: the author might really mean a few milliseconds.
- Message id `suspiciousDuration`, reported on the numeric literal. Text (catalogue): "A number under 50 is passed as milliseconds, which is almost always seconds. Fix: Write the value in ms, for example `30_000`". The text names the default 50 as an example; with a custom `minMs` it is unchanged.
- Suggestion id `toMilliseconds`, text: what "The number reads as seconds", fix "Replace it with the value in milliseconds, for example `30_000`". It replaces the literal by `n * 1000` written as a source number: computed on the decimal text (no floating point error: `1.1` gives `1_100`), integers from 1000 get `_` thousands separators, smaller results are plain (`0.5` gives `500`). When `n * 1000` is not a whole number (`0.0004`) the report does not offer it.
- Suggestion id `markMilliseconds` (T-1184, D-H7-05), offered on every report after `toMilliseconds`, text: what "The number is meant in milliseconds", fix "Add the unit comment `/* ms *\/` right after the number". It inserts ` /* ms *\/` directly after the literal and keeps the number.
- Unit comment: a block comment whose text is exactly `ms` (surrounding spaces ignored, so `/*ms*\/` counts too) that follows the literal with only spaces or tabs in between marks the number as intended milliseconds, and the literal is not reported. Anything else is no mark: a comment with another text (`/* s *\/`, `/* ms, see retry *\/`), a line comment (`// ms`), a comment before the literal, a comment after a comma or other token, or a comment on the next line.
- Millisecond positions (exported constant `MS_KEYS = ['delay', 'maxDelay', 'max', 'base', 'ttl', 'windowMs', 'idleTtl', 'maxWait', 'abandonAfter', 'releaseDeadline']`):
  - positional: the first argument of `sleep(...)`, where `sleep` is imported from `@better-effect/*` or is a destructured binding of the parameter of an op body (`op()(async ({ sleep }) => ...)`); the second argument of `timeout(op, ms)` with `timeout` imported from `@better-effect/*`;
  - option keys: a property whose key is in `MS_KEYS` (plain or string-literal key) in an object-literal argument of a call whose callee is imported from `@better-effect/*` (`retry(x, { delay })`, `memo(f, { ttl })`, `exponential({ base })`).
  Aliases and namespace members are followed.
- Reported value: a numeric literal `n` with `0 < n < minMs` (decimals, separators, exponent forms all by their value). Not reported: `0`, any `n >= minMs`, a negative or computed expression, an identifier, a literal in another position (`times: 3`), a call whose callee is not imported from `@better-effect/*`.
- Options: `{ minMs?: number }` with a number `>= 0`, default constant `DEFAULT_MIN_MS = 50`. `minMs: 0` reports nothing. No other keys.

```gherkin
@rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20 @enforcer
Feature: @better-effect/no-suspicious-duration

  Background:
    Given the rule "@better-effect/no-suspicious-duration" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "op", "timeout" and "sleep" are imported from "@better-effect/core"
    And "retry" and "exponential" are imported from "@better-effect/schedule"
    And "memo" is imported from "@better-effect/cache"
    And every report that shows applying toMilliseconds also offers markMilliseconds, which writes " /* ms *\/" right after the covered number

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: a timeout of 30 is thirty milliseconds
    Given the source
      """ts
      const guarded = timeout(load, 30)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:31 covering "30"
    And applying suggestion toMilliseconds gives
      """ts
      const guarded = timeout(load, 30_000)
      """

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: the delay key of retry options
    Given the source
      """ts
      retry(call, { times: 3, delay: 5 })
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:32 covering "5"
    And applying suggestion toMilliseconds gives
      """ts
      retry(call, { times: 3, delay: 5_000 })
      """

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: the sleep of the op context
    Given the source
      """ts
      op()(async ({ sleep }) => {
        await sleep(2)
      })
      """
    When the rule runs
    Then it reports suspiciousDuration at 2:15 covering "2"
    And applying suggestion toMilliseconds gives
      """ts
      op()(async ({ sleep }) => {
        await sleep(2_000)
      })
      """

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: the imported sleep of core
    Given the source
      """ts
      await sleep(10)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:13 covering "10"
    And applying suggestion toMilliseconds gives
      """ts
      await sleep(10_000)
      """

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: every millisecond key of the list is checked
    Given the source
      """ts
      const a = memo(load, { ttl: 30, idleTtl: 5 })
      const b = exponential({ base: 2, max: 20 })
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:29 covering "30"
    And it reports suspiciousDuration at 1:42 covering "5"
    And it reports suspiciousDuration at 2:31 covering "2"
    And it reports suspiciousDuration at 2:39 covering "20"
    And each report offers toMilliseconds with the value times 1000 (`30_000`, `5_000`, `2_000`, `20_000`)

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: a fraction becomes whole milliseconds without grouping below 1000
    Given the source
      """ts
      timeout(load, 0.5)
      timeout(save, 1.1)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:15 covering "0.5"
    And it reports suspiciousDuration at 2:15 covering "1.1"
    And applying suggestion toMilliseconds to the first gives "timeout(load, 500)"
    And applying suggestion toMilliseconds to the second gives "timeout(save, 1_100)"

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20 @DL-56 @D-H7-05
  Scenario: a value whose thousandfold is not whole offers only the unit comment
    Given the source
      """ts
      timeout(load, 0.0004)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:15 covering "0.0004"
    And the report does not offer toMilliseconds
    And applying suggestion markMilliseconds gives "timeout(load, 0.0004 /* ms *\/)"

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: 49 is suspicious and 50 is not
    Given the source
      """ts
      timeout(a, 49)
      timeout(b, 50)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:12 covering "49"
    And applying suggestion toMilliseconds to the first gives "timeout(a, 49_000)"
    And the second line is not reported

  @fix:none @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: zero, large values, non-time keys and computed values are valid
    Given the source
      """ts
      timeout(load, 30_000)
      retry(call, { times: 3, delay: 0 })
      retry(call, { times: 3, delay: 250 })
      memo(load, { ttl: ttlMs })
      timeout(load, -5)
      timeout(load, seconds * 1000)
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: the minMs option lowers the threshold
    Given the rule option { minMs: 10 }
    And the source
      """ts
      timeout(a, 30)
      timeout(b, 5)
      """
    When the rule runs
    Then it reports suspiciousDuration at 2:12 covering "5"
    And applying suggestion toMilliseconds gives "timeout(b, 5_000)"
    And the first line is not reported

  @fix:none @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: minMs of zero accepts every number
    Given the rule option { minMs: 0 }
    And the source
      """ts
      timeout(load, 1)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: a timeout of another library is valid
    Given "timeout" is imported from "some-lib"
    And the source
      """ts
      timeout(fn, 30)
      other({ delay: 5 })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: a sleep that is not the op context and not imported is valid
    Given the source
      """ts
      function pause({ sleep }) {
        return sleep(2)
      }
      """
    When the rule runs
    Then it reports nothing
    And the parameter is not the parameter of an op body

  @fix:none @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { minMs: -1 }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And { minMs: '50' } and the unknown key { max: 50 } are rejected the same way

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: applying the suggestion makes a second pass clean
    Given the source
      """ts
      retry(sync, { times: 2, delay: 3 })
      """
    When the rule runs and suggestion toMilliseconds is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-suspicious-duration @phase3 @catalogue:16 @DV-20
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      timeout(fetchAll, 12)
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports suspiciousDuration at 1:19 covering "12" with the same message text
    And hosts that apply suggestions offer toMilliseconds and markMilliseconds with the same output
    And no host crashes or needs type information
  @fix:none @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: a block unit comment right after the number marks intended milliseconds
    Given the source
      """ts
      retry(call, { times: 3, delay: 10 /* ms *\/ })
      timeout(load, 5 /*ms*\/)
      await sleep(2/*  ms  *\/)
      memo(load, { ttl: 30	/* ms *\/, idleTtl: 1 /* ms *\/ })
      """
    When the rule runs
    Then it reports nothing

  @fix:suggest @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: the markMilliseconds suggestion writes the unit comment
    Given the source
      """ts
      retry(call, { times: 3, maxDelay: 7 })
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:35 covering "7"
    And it offers toMilliseconds first and markMilliseconds second
    And applying suggestion markMilliseconds gives
      """ts
      retry(call, { times: 3, maxDelay: 7 /* ms *\/ })
      """

  @fix:suggest @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: applying the markMilliseconds suggestion makes a second pass clean
    Given the source
      """ts
      retry(sync, { times: 2, delay: 3 })
      """
    When the rule runs and suggestion markMilliseconds is applied
    And the rule runs again on the output
    Then the second run reports nothing

  @fix:suggest @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: a comment with another unit or text is no mark
    Given the source
      """ts
      timeout(load, 10 /* s *\/)
      timeout(save, 10 /* ms, see retry *\/)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:15 covering "10"
    And it reports suspiciousDuration at 2:15 covering "10"
    And each report offers toMilliseconds (`10_000`) and markMilliseconds

  @fix:suggest @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: a line comment is no mark
    Given the source
      """ts
      timeout(
        load,
        10 // ms
      )
      """
    When the rule runs
    Then it reports suspiciousDuration at 3:3 covering "10"
    And applying suggestion markMilliseconds gives "  10 /* ms *\/ // ms" on line 3

  @fix:suggest @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: a unit comment before the number is no mark
    Given the source
      """ts
      timeout(load, /* ms *\/ 10)
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:24 covering "10"
    And it offers toMilliseconds (`10_000`) and markMilliseconds

  @fix:suggest @rule:no-suspicious-duration @DL-56 @D-H7-05 @T-1184
  Scenario: a unit comment that is not directly after the number is no mark
    Given the source
      """ts
      retry(call, { delay: 10, /* ms *\/ times: 3 })
      timeout(
        load,
        20
        /* ms *\/
      )
      """
    When the rule runs
    Then it reports suspiciousDuration at 1:22 covering "10"
    And it reports suspiciousDuration at 4:3 covering "20"
    And each report offers toMilliseconds and markMilliseconds
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noSuspiciousDurationRule } from '../../src/rules/no-suspicious-duration.ts';

// The header is the feature text verbatim except that every `*/` is written `*\/`, because a block comment
// cannot contain its own terminator (the unit comment `/* ms */` of T-1184).
// The rule never autofixes (`output: null`); the editor suggestions `toMilliseconds` (when the thousandfold is
// whole) and `markMilliseconds` (always, second) are asserted per report. The feature shows each source without
// imports (stated in the Background): every case prepends a head and the positions below are the feature's
// positions shifted by the head length. A hit names its covered text and the replacement the suggestion writes;
// the suggested output is the source with exactly that text replaced, so the position is checked too (a wrong
// column fails at load). Syntax only, so no typed table. The harness adds no idempotency case for suggestions, so
// the second-pass scenario is a valid case with the suggested output.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-suspicious-duration';

const DECLS = [
  'declare const load: unknown;',
  'declare const save: unknown;',
  'declare const call: unknown;',
  'declare const a: unknown;',
  'declare const b: unknown;',
  'declare const sync: unknown;',
  'declare const fetchAll: unknown;',
  'declare const fn: unknown;',
  'declare const ttlMs: number;',
  'declare const seconds: number;',
  'declare function other(options: unknown): void;',
];
const IMPORTS = [
  "import { op, timeout, sleep } from '@better-effect/core';",
  "import { retry, exponential } from '@better-effect/schedule';",
  "import { memo } from '@better-effect/cache';",
];
const HEAD = [...IMPORTS, ...DECLS];

/** One expected report: position, covered text, and the text toMilliseconds writes (omitted: not offered). */
type Hit = readonly [line: number, column: number, covering: string, replacement?: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering, replacement]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    const base = { messageId: 'suspiciousDuration', line: head.length + line, column };
    const rewrite = (written: string): string =>
      lines(
        ...head,
        ...body.map((text, index) =>
          index === line - 1
            ? `${text.slice(0, column - 1)}${written}${text.slice(column - 1 + covering.length)}`
            : text,
        ),
      );
    const marked = { messageId: 'markMilliseconds', output: rewrite(`${covering} /* ms */`) };
    return {
      ...base,
      suggestions:
        replacement === undefined
          ? [marked]
          : [{ messageId: 'toMilliseconds', output: rewrite(replacement) }, marked],
    };
  });
}

interface Extra {
  readonly head?: readonly string[];
  readonly options?: unknown[];
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  extra: Extra = {},
): InvalidCase {
  const head = extra.head ?? HEAD;
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

function valid1(name: string, body: readonly string[], extra: Extra = {}): ValidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...(extra.head ?? HEAD), ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
  };
}

const valid: ValidCase[] = [
  valid1('zero, large values, non-time keys and computed values are valid', [
    'timeout(load, 30_000)',
    'retry(call, { times: 3, delay: 0 })',
    'retry(call, { times: 3, delay: 250 })',
    'memo(load, { ttl: ttlMs })',
    'timeout(load, -5)',
    'timeout(load, seconds * 1000)',
  ]),
  valid1('minMs of zero accepts every number', ['timeout(load, 1)'], {
    options: [{ minMs: 0 }],
  }),
  valid1('a timeout of another library is valid', ['timeout(fn, 30)', 'other({ delay: 5 })'], {
    head: [
      "import { op, sleep } from '@better-effect/core';",
      "import { timeout } from 'some-lib';",
      ...DECLS,
    ],
  }),
  valid1('a sleep that is not the op context and not imported is valid', [
    'function pause({ sleep }) {',
    '  return sleep(2)',
    '}',
  ]),
  valid1('applying the suggestion makes a second pass clean', [
    'retry(sync, { times: 2, delay: 3_000 })',
  ]),
  valid1('a block unit comment right after the number marks intended milliseconds', [
    'retry(call, { times: 3, delay: 10 /* ms */ })',
    'timeout(load, 5 /*ms*/)',
    'await sleep(2/*  ms  */)',
    'memo(load, { ttl: 30\t/* ms */, idleTtl: 1 /* ms */ })',
  ]),
  valid1('applying the markMilliseconds suggestion makes a second pass clean', [
    'retry(sync, { times: 2, delay: 3 /* ms */ })',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a timeout of 30 is thirty milliseconds',
    ['const guarded = timeout(load, 30)'],
    [[1, 31, '30', '30_000']],
  ),
  invalid1(
    'the delay key of retry options',
    ['retry(call, { times: 3, delay: 5 })'],
    [[1, 32, '5', '5_000']],
  ),
  invalid1(
    'the sleep of the op context',
    ['op()(async ({ sleep }) => {', '  await sleep(2)', '})'],
    [[2, 15, '2', '2_000']],
  ),
  invalid1('the imported sleep of core', ['await sleep(10)'], [[1, 13, '10', '10_000']]),
  invalid1(
    'every millisecond key of the list is checked',
    [
      'const a = memo(load, { ttl: 30, idleTtl: 5 })',
      'const b = exponential({ base: 2, max: 20 })',
    ],
    [
      [1, 29, '30', '30_000'],
      [1, 42, '5', '5_000'],
      [2, 31, '2', '2_000'],
      [2, 39, '20', '20_000'],
    ],
    {
      head: [...IMPORTS, ...DECLS.filter((line) => !line.includes(' a:') && !line.includes(' b:'))],
    },
  ),
  invalid1(
    'a fraction becomes whole milliseconds without grouping below 1000',
    ['timeout(load, 0.5)', 'timeout(save, 1.1)'],
    [
      [1, 15, '0.5', '500'],
      [2, 15, '1.1', '1_100'],
    ],
  ),
  invalid1(
    'a value whose thousandfold is not whole offers only the unit comment',
    ['timeout(load, 0.0004)'],
    [[1, 15, '0.0004']],
  ),
  invalid1(
    '49 is suspicious and 50 is not',
    ['timeout(a, 49)', 'timeout(b, 50)'],
    [[1, 12, '49', '49_000']],
  ),
  invalid1(
    'the minMs option lowers the threshold',
    ['timeout(a, 30)', 'timeout(b, 5)'],
    [[2, 12, '5', '5_000']],
    { options: [{ minMs: 10 }] },
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['timeout(fetchAll, 12)'],
    [[1, 19, '12', '12_000']],
  ),
  invalid1(
    'the markMilliseconds suggestion writes the unit comment',
    ['retry(call, { times: 3, maxDelay: 7 })'],
    [[1, 35, '7', '7_000']],
  ),
  invalid1(
    'a comment with another unit or text is no mark',
    ['timeout(load, 10 /* s */)', 'timeout(save, 10 /* ms, see retry */)'],
    [
      [1, 15, '10', '10_000'],
      [2, 15, '10', '10_000'],
    ],
  ),
  invalid1(
    'a line comment is no mark',
    ['timeout(', '  load,', '  10 // ms', ')'],
    [[3, 3, '10', '10_000']],
  ),
  invalid1(
    'a unit comment before the number is no mark',
    ['timeout(load, /* ms */ 10)'],
    [[1, 24, '10', '10_000']],
  ),
  invalid1(
    'a unit comment that is not directly after the number is no mark',
    [
      'retry(call, { delay: 10, /* ms */ times: 3 })',
      'timeout(',
      '  load,',
      '  20',
      '  /* ms */',
      ')',
    ],
    [
      [1, 22, '10', '10_000'],
      [4, 3, '20', '20_000'],
    ],
  ),
];

runRuleCases(NAME, noSuspiciousDurationRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-suspicious-duration options', () => {
  it('[no-suspicious-duration] accepts no option and a non-negative minMs', () => {
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: 10 }])).toBe(true);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: 0 }])).toBe(true);
  });
  it('[no-suspicious-duration] rejects a negative number, a string and an unknown key', () => {
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: -1 }])).toBe(false);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ minMs: '50' }])).toBe(false);
    expect(acceptsOptions(NAME, noSuspiciousDurationRule, [{ max: 50 }])).toBe(false);
  });
});
