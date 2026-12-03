/*
Feature: lint/no-magic-option-values (packages/lint, src/rules/no-magic-option-values.ts)

  A number that tunes behaviour belongs in a named constant, where someone can find and change it (CC-15, lint plan row 65).
  The rule is for our repository only (owner decision Q34): catalogue letter I, preset `internal`, never a user preset. No fix.
  `magicOptionValue`, data `{ name }`: "The option `{{name}}` is set to an inline number, so nobody can find or tune it in one place"
  `magicTimeout`: "The deadline of `timeout` is an inline number, so nobody can find or tune it in one place"
  Fix text of both: "move the number into a named constant next to the use, or into config when it differs per environment, and pass the constant; 0 and 1 may stay inline"
  1. A test file (by its suffix, or in a `test/` or `__tests__/` folder) is never reported.
  2. Our imports are the value imports of `@better-effect/<pkg>` and `@better-effect/kit/<pkg>` for the shared package list plus `cli` and `lint` (`OWN_PACKAGES`).
  3. A call is ours when its callee is such a name, or a member of such a namespace by name or by a literal key, and that name really is the import, not a shadowing local or parameter.
  4. In every object literal argument of our call, each property is judged whatever its key, nested object literals included; a number other than 0 and 1 is reported with the key path as `name`. A key that is not a literal is shown as its source text in brackets and is never evaluated.
  5. In `timeout` of core, an inline number other than 0 and 1 as the second argument is reported.
  6. An inline number is a number literal, a signed one, or arithmetic over such numbers, with a finite result.
  7. Type-only syntax (`as`, `satisfies`, `<T>`, `!`, type arguments, parentheses) around the callee, its namespace or key, an options object or a value hides nothing.

  Background:
    Given the first three lines of every source are:
      """ts
      import { timeout } from '@better-effect/core';
      import { retry } from '@better-effect/schedule';
      import * as schedule from '@better-effect/schedule';
      """
    And `op` and `KEY` are free names
    And the rule has no options
    And every source gives the same result in ESLint (typescript-eslint parser) and in oxlint

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario: [NMO-01] invalid: an inline number in an options object of our call is reported
    Given lines 4 to 20 of the source are:
      """ts
      retry(op, { times: 3 });
      retry(op, { delay: 5 * 60_000 });
      retry(op, { times: -2 });
      retry(op, { factor: 0.5 });
      schedule.breaker({ policy: { openMs: 30_000 } })(op);
      retry(op, { ['times']: 3 });
      retry(op, { 3: 7 });
      retry(op, { [KEY]: 3 });
      schedule.breaker({ policy: { [KEY]: 30_000 } })(op);
      schedule['retry'](op, { times: 3 });
      retry(op, { times: 3 as const });
      retry(op, { delay: <number>250 });
      retry(op, { times: 4 } as const);
      (retry as typeof retry)(op, { times: 3 });
      (schedule as typeof schedule).breaker({ policy: { openMs: 30_000 } })(op);
      (schedule satisfies object)['retry' as const](op, { times: 3 });
      (retry<number>)(op, { times: 3 });
      """
    When the rule runs
    Then it reports `magicOptionValue` exactly seventeen times, at these line:column positions with these names:
      """text
      4:20 times        5:20 delay          6:20 times          7:21 factor
      8:38 policy.openMs  9:24 times        10:16 3             11:20 [KEY]
      12:37 policy[KEY]   13:32 times       14:20 times         15:20 delay
      16:20 times       17:38 times         18:59 policy.openMs 19:60 times
      20:30 times
      """

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario: [NMO-02] invalid: an inline deadline of timeout is reported
    Given lines 4 to 7 of the source are:
      """ts
      timeout(op, 5000);
      timeout(op, 2 * 1000, { orElse: () => op });
      timeout(op, 5000 as number);
      (timeout as typeof timeout)(op, 5000);
      """
    When the rule runs
    Then it reports `magicTimeout` at 4:13, 5:13, 6:13 and 7:33, and nothing for the `orElse` function

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario: [NMO-03] valid: 0, 1, named constants and values that are not numbers are accepted
    Given calls with `times: 0` and `times: 1`
    And a named constant `TIMES` as the value, bare and under `as number`, and a member read `POLICY.times`
    And the values `Infinity` and `Number.MAX_SAFE_INTEGER`
    And `timeout(op, DEADLINE)` with a named constant
    And a spread element, a string value and a function value that returns a number
    When the rule runs
    Then it reports nothing

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario: [NMO-04] valid: only calls that really invoke our imports are judged
    Given a call of a name imported from `other-lib`, a call of a local function and an options object annotated with a type imported from us
    And a function whose parameters shadow `retry`, `schedule` and `timeout`, and that calls each of them with inline numbers, plain and under type syntax
    When the rule runs
    Then it reports nothing

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario Outline: [NMO-05] valid: test files are skipped
    Given the sources of NMO-01 and NMO-02 together in the file `<filename>`
    When the rule runs
    Then it reports nothing

    Examples:
      | filename               |
      | src/retry.spec.ts      |
      | test/retry.ts          |
      | src/__tests__/retry.ts |

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario: [NMO-06] exceptional: the rule takes no options
    Then the options `[]` are accepted
    And the options `[{ allow: [2] }]` are rejected

  @rule:no-magic-option-values @fix:none @CC-15 @DL-122
  Scenario: [NMO-07] invalid: the cli and lint packages are ours too
    Given a source with these four lines, instead of the Background ones:
      """ts
      import { check } from '@better-effect/cli';
      import { checkFixMessages } from '@better-effect/lint';
      check({ batchSize: 50 });
      checkFixMessages({ limit: 3 });
      """
    When the rule runs
    Then it reports `magicOptionValue` at 3:20 with name `batchSize` and at 4:27 with name `limit`, and nothing else

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { noMagicOptionValuesRule } from '../../src/rules/no-magic-option-values.ts';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';

const NAME = 'no-magic-option-values';
const OPTION = 'magicOptionValue';
const TIMEOUT = 'magicTimeout';

const HEADER: readonly string[] = [
  "import { timeout } from '@better-effect/core';",
  "import { retry } from '@better-effect/schedule';",
  "import * as schedule from '@better-effect/schedule';",
];

/** The three import lines of the Background, then `lines` from line 4 on. */
function source(...lines: readonly string[]): string {
  return [...HEADER, ...lines].join('\n');
}

const OPTION_LINES: readonly string[] = [
  'retry(op, { times: 3 });',
  'retry(op, { delay: 5 * 60_000 });',
  'retry(op, { times: -2 });',
  'retry(op, { factor: 0.5 });',
  'schedule.breaker({ policy: { openMs: 30_000 } })(op);',
  "retry(op, { ['times']: 3 });",
  'retry(op, { 3: 7 });',
  'retry(op, { [KEY]: 3 });',
  'schedule.breaker({ policy: { [KEY]: 30_000 } })(op);',
  "schedule['retry'](op, { times: 3 });",
  'retry(op, { times: 3 as const });',
  'retry(op, { delay: <number>250 });',
  'retry(op, { times: 4 } as const);',
  '(retry as typeof retry)(op, { times: 3 });',
  '(schedule as typeof schedule).breaker({ policy: { openMs: 30_000 } })(op);',
  "(schedule satisfies object)['retry' as const](op, { times: 3 });",
  '(retry<number>)(op, { times: 3 });',
];

/** Line, column and name of each report of NMO-01. */
const OPTION_REPORTS: readonly (readonly [number, number, string])[] = [
  [4, 20, 'times'],
  [5, 20, 'delay'],
  [6, 20, 'times'],
  [7, 21, 'factor'],
  [8, 38, 'policy.openMs'],
  [9, 24, 'times'],
  [10, 16, '3'],
  [11, 20, '[KEY]'],
  [12, 37, 'policy[KEY]'],
  [13, 32, 'times'],
  [14, 20, 'times'],
  [15, 20, 'delay'],
  [16, 20, 'times'],
  [17, 38, 'times'],
  [18, 59, 'policy.openMs'],
  [19, 60, 'times'],
  [20, 30, 'times'],
];

const TIMEOUT_LINES: readonly string[] = [
  'timeout(op, 5000);',
  'timeout(op, 2 * 1000, { orElse: () => op });',
  'timeout(op, 5000 as number);',
  '(timeout as typeof timeout)(op, 5000);',
];

const SKIPPED_FILES: readonly string[] = [
  'src/retry.spec.ts',
  'test/retry.ts',
  'src/__tests__/retry.ts',
];

const valid: readonly ValidCase[] = [
  {
    name: `[${NAME}] [NMO-03] valid: 0, 1, named constants and values that are not numbers are accepted`,
    code: source(
      'retry(op, { times: 0 });',
      'retry(op, { times: 1 });',
      'const TIMES = 3;',
      'retry(op, { times: TIMES });',
      'retry(op, { times: TIMES as number });',
      'const POLICY = { times: 3 };',
      'retry(op, { times: POLICY.times });',
      'retry(op, { times: Infinity });',
      'retry(op, { delay: Number.MAX_SAFE_INTEGER });',
      'const DEADLINE = 5000;',
      'timeout(op, DEADLINE);',
      'retry(op, { ...BASE });',
      "retry(op, { label: 'three', when: () => 3 });",
    ),
  },
  {
    name: `[${NAME}] [NMO-04] valid: only calls that really invoke our imports are judged`,
    code: source(
      "import { retry as other } from 'other-lib';",
      'other(op, { times: 3 });',
      'function setup(options: { size: number }): void {}',
      'setup({ size: 8 });',
      "import type { RetryOptions } from '@better-effect/schedule';",
      'const options: RetryOptions = { times: 3 };',
      'export function shadowed(',
      '  retry: (task: unknown, options: object) => void,',
      '  schedule: { breaker: (options: object) => (task: unknown) => void },',
      '  timeout: (task: unknown, ms: number) => void,',
      '): void {',
      '  retry(op, { times: 3 });',
      '  schedule.breaker({ policy: { openMs: 30_000 } })(op);',
      '  timeout(op, 5000);',
      '  (retry as typeof retry)(op, { times: 3 });',
      '  (schedule as typeof schedule).breaker({ policy: { openMs: 30_000 } })(op);',
      '  (timeout as typeof timeout)(op, 5000);',
      '}',
    ),
  },
  ...SKIPPED_FILES.map((filename) => ({
    name: `[${NAME}] [NMO-05] valid: test files are skipped (${filename})`,
    filename,
    code: source(...OPTION_LINES, ...TIMEOUT_LINES),
  })),
];

const invalid: readonly InvalidCase[] = [
  {
    name: `[${NAME}] [NMO-01] invalid: an inline number in an options object of our call is reported`,
    code: source(...OPTION_LINES),
    errors: OPTION_REPORTS.map(([line, column, name]) => reportAt(OPTION, line, column, { name })),
    output: null,
  },
  {
    name: `[${NAME}] [NMO-02] invalid: an inline deadline of timeout is reported`,
    code: source(...TIMEOUT_LINES),
    errors: [
      reportAt(TIMEOUT, 4, 13),
      reportAt(TIMEOUT, 5, 13),
      reportAt(TIMEOUT, 6, 13),
      reportAt(TIMEOUT, 7, 33),
    ],
    output: null,
  },
  {
    name: `[${NAME}] [NMO-07] invalid: the cli and lint packages are ours too`,
    code: [
      "import { check } from '@better-effect/cli';",
      "import { checkFixMessages } from '@better-effect/lint';",
      'check({ batchSize: 50 });',
      'checkFixMessages({ limit: 3 });',
    ].join('\n'),
    errors: [
      reportAt(OPTION, 3, 20, { name: 'batchSize' }),
      reportAt(OPTION, 4, 27, { name: 'limit' }),
    ],
    output: null,
  },
];

runRuleCases(NAME, noMagicOptionValuesRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-magic-option-values options', () => {
  it('[NMO-06] exceptional: the rule takes no options', () => {
    expect(acceptsOptions(NAME, noMagicOptionValuesRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noMagicOptionValuesRule, [{ allow: [2] }])).toBe(false);
  });
});
