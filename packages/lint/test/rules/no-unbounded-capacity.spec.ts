/*
# @better-effect/no-unbounded-capacity

Enforcer rule, backlog batch D (plan row #24, QG-10 guarantee G5, S-sync-12, D-15; task T-962). A channel, topic or semaphore with capacity `Infinity` never applies back pressure: a fast producer fills memory until the process dies, and a semaphore of `Infinity` is no semaphore. A finite number is a decision; `Infinity` is usually a missing one. When the unbounded size is intended (the fan-out is bounded upstream), the author says so in a comment next to it, and the rule stays quiet. The rule is in `strict` only (letter S).

Status of the API: channels, topics and semaphores belong to the sync wave of better-effect (S-sync-12), which core does not ship yet. The rule matches `channel`, `topic` and `semaphore` by import and stays dormant until those exports exist (precedent T-805, T-811). The `concurrency` option key of `all`-style calls (D-15) is part of the opt-in branch. Spec fixtures are text only.

Rule contract:
- Severity `warn` (catalogue row `no-unbounded-capacity`; presets `strict`, `migrate-from-effect`; NOT in `recommended`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`: the right number is a design choice.
- Message id `unboundedCapacity`, reported on the infinite VALUE expression (the `Infinity` identifier, the member `Number.POSITIVE_INFINITY`, or the string literal `'unbounded'`), not on the whole call. Text (catalogue): "`Infinity` capacity on a channel, topic or semaphore hides a memory risk. Fix: Write a number, or justify `Infinity` in a comment".
- Infinite value: the identifier `Infinity` when it is the unshadowed global (a local binding of that name is not), or the member expression `Number.POSITIVE_INFINITY` with an unshadowed global `Number`; for the concurrency branch also the string literal `'unbounded'`.
- Capacity positions (always on): the `capacity` property of the object-literal first argument of `channel(...)` and `topic(...)`; the first argument of `semaphore(...)`. The callees are imported from a `@better-effect/*` module (aliases and namespace members followed).
- Concurrency position (only with `flagConcurrency: true`): a `concurrency` property of an object-literal argument of any call whose callee is imported from `@better-effect/*` (`all(xs, { concurrency: 'unbounded' })`).
- Justification: a comment (line comment, or a block comment in a file that uses them) that sits on the same line as the infinite value, or that ends on the line directly above the value's line, silences the report. Any text counts; the rule does not read it.
- Options: `{ flagConcurrency?: boolean }`, default constant `DEFAULT_FLAG_CONCURRENCY = false`. No other keys.
- Not reported: finite numbers and non-literal expressions (`capacity: limit`), `channel()` with no options, `Infinity` anywhere else, callees of another library, and, with the default option, every `concurrency` value.

```gherkin
@rule:no-unbounded-capacity @phase3 @catalogue:24 @enforcer
Feature: @better-effect/no-unbounded-capacity

  Background:
    Given the rule "@better-effect/no-unbounded-capacity" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "channel", "topic" and "semaphore" are imported from "@better-effect/sync"
    And "all" is imported from "@better-effect/core"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a channel with infinite capacity
    Given the source
      """ts
      const events = channel({ capacity: Infinity })
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:36 covering "Infinity"
    And the report has no suggestions

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a topic with infinite capacity
    Given the source
      """ts
      const feed = topic({ name: 'prices', capacity: Infinity })
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:48 covering "Infinity"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a semaphore with POSITIVE_INFINITY
    Given the source
      """ts
      const gate = semaphore(Number.POSITIVE_INFINITY)
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:24 covering "Number.POSITIVE_INFINITY"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: finite capacities are valid
    Given the source
      """ts
      const a = channel({ capacity: 100 })
      const b = topic({ capacity: limit })
      const c = semaphore(4)
      const d = channel()
      const e = semaphore(Number.MAX_SAFE_INTEGER)
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a comment on the same line justifies the value
    Given the source
      """ts
      const gate = semaphore(Infinity) // fan-out is bounded upstream
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a comment on the line above justifies the value
    Given the source
      """ts
      const events = channel({
        // the producer is rate limited by the broker
        capacity: Infinity,
      })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a comment two lines away does not justify the value
    Given the source
      """ts
      // channel for the audit stream
      const audit = channel({
        name: 'audit',
        capacity: Infinity,
      })
      """
    When the rule runs
    Then it reports unboundedCapacity at 4:13 covering "Infinity"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a local binding named Infinity is not the global
    Given the source
      """ts
      function make(Infinity) {
        return channel({ capacity: Infinity })
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: with flagConcurrency an unbounded concurrency option is reported
    Given the rule option { flagConcurrency: true }
    And the source
      """ts
      all(jobs, { concurrency: 'unbounded' })
      all(tasks, { concurrency: Infinity })
      """
    When the rule runs
    Then it reports unboundedCapacity at 1:26 covering "'unbounded'"
    And it reports unboundedCapacity at 2:27 covering "Infinity"

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: with flagConcurrency a numeric concurrency or a justified one is valid
    Given the rule option { flagConcurrency: true }
    And the source
      """ts
      all(jobs, { concurrency: 8 })
      all(tasks, { concurrency: 'unbounded' }) // the list has three items
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: by default the concurrency option is not checked
    Given the source
      """ts
      all(jobs, { concurrency: 'unbounded' })
      all(tasks, { concurrency: Infinity })
      """
    When the rule runs
    Then it reports nothing
    And the capacity positions of channel, topic and semaphore stay checked

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a channel of another library is valid
    Given "channel" is imported from "some-queue-lib"
    And the source
      """ts
      const q = channel({ capacity: Infinity })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: a capacity key of a call that is not channel or topic is not checked
    Given the source
      """ts
      const m = memo(load, { capacity: Infinity })
      """
    When the rule runs
    Then it reports nothing
    And only channel, topic and semaphore have a capacity position in this rule

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { flagConcurrency: 'yes' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema
    And the unknown key { flagCapacity: true } is rejected the same way

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: the same report on a second run of the same source
    Given the source
      """ts
      const mail = channel({ capacity: Infinity, name: 'mail' })
      """
    When the rule runs twice on the same source
    Then both runs report unboundedCapacity at 1:34 covering "Infinity"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-unbounded-capacity @phase3 @catalogue:24
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      const jobs = topic({ capacity: Infinity })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports unboundedCapacity at 1:32 covering "Infinity" with the same message text
    And no host crashes or needs type information
```

```gherkin
Scenario: bracketed keys (T-1286, kit-computed-keys.feature.md)
  Given channel({ ['capacity']: Infinity }) then it reports unboundedCapacity at 1:40 covering "Infinity"
  And channel({ [key]: Infinity }) reports nothing
```
Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnboundedCapacityRule } from '../../src/rules/no-unbounded-capacity.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. Dormant branches (`channel`, `topic`, `semaphore`) use the documented module name
// `@better-effect/sync`. Each expected report names the text it covers; `invalid1` checks that text at the
// position, so a wrong column fails at load. Syntax only, so no typed table.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-unbounded-capacity';

const SYNC = "import { channel, topic, semaphore } from '@better-effect/sync';";
const CORE = "import { all } from '@better-effect/core';";
const DECLS = ['declare const limit: number;'];
const LISTS = ['declare const jobs: unknown;', 'declare const tasks: unknown;'];
const HEAD = [SYNC, CORE, ...DECLS, ...LISTS];
const HEAD_NO_JOBS = [SYNC, CORE, ...DECLS];

/** One expected report: position in the feature source and covered text. */
type Hit = readonly [line: number, column: number, covering: string];

function reports(
  head: readonly string[],
  body: readonly string[],
  hits: readonly Hit[],
): ExpectedReport[] {
  return hits.map(([line, column, covering]) => {
    const row = body[line - 1] ?? '';
    if (!row.startsWith(covering, column - 1)) {
      throw new Error(`bad position ${String(line)}:${String(column)} "${covering}"`);
    }
    return { messageId: 'unboundedCapacity', line: head.length + line, column };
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

const flag = [{ flagConcurrency: true }];

const valid: ValidCase[] = [
  valid1('finite capacities are valid', [
    'const a = channel({ capacity: 100 })',
    'const b = topic({ capacity: limit })',
    'const c = semaphore(4)',
    'const d = channel()',
    'const e = semaphore(Number.MAX_SAFE_INTEGER)',
  ]),
  valid1('an unreadable computed key is not a capacity', [
    'declare const key: string;',
    'const q = channel({ [key]: Infinity })',
  ]),
  valid1('a comment on the same line justifies the value', [
    'const gate = semaphore(Infinity) // fan-out is bounded upstream',
  ]),
  valid1('a comment on the line above justifies the value', [
    'const events = channel({',
    '  // the producer is rate limited by the broker',
    '  capacity: Infinity,',
    '})',
  ]),
  valid1('a local binding named Infinity is not the global', [
    'function make(Infinity) {',
    '  return channel({ capacity: Infinity })',
    '}',
  ]),
  valid1(
    'with flagConcurrency a numeric concurrency or a justified one is valid',
    [
      'all(jobs, { concurrency: 8 })',
      "all(tasks, { concurrency: 'unbounded' }) // the list has three items",
    ],
    { options: flag },
  ),
  valid1('by default the concurrency option is not checked', [
    "all(jobs, { concurrency: 'unbounded' })",
    'all(tasks, { concurrency: Infinity })',
  ]),
  valid1('a channel of another library is valid', ['const q = channel({ capacity: Infinity })'], {
    head: ["import { channel } from 'some-queue-lib';", ...DECLS],
  }),
  valid1(
    'a capacity key of a call that is not channel or topic is not checked',
    ['const m = memo(load, { capacity: Infinity })'],
    {
      head: [SYNC, "import { memo } from '@better-effect/cache';", 'declare const load: unknown;'],
    },
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'a bracketed capacity key is read like the plain key',
    ["const events = channel({ ['capacity']: Infinity })"],
    [[1, 40, 'Infinity']],
  ),
  invalid1(
    'a channel with infinite capacity',
    ['const events = channel({ capacity: Infinity })'],
    [[1, 36, 'Infinity']],
  ),
  invalid1(
    'a topic with infinite capacity',
    ["const feed = topic({ name: 'prices', capacity: Infinity })"],
    [[1, 48, 'Infinity']],
  ),
  invalid1(
    'a semaphore with POSITIVE_INFINITY',
    ['const gate = semaphore(Number.POSITIVE_INFINITY)'],
    [[1, 24, 'Number.POSITIVE_INFINITY']],
  ),
  invalid1(
    'a comment two lines away does not justify the value',
    [
      '// channel for the audit stream',
      'const audit = channel({',
      "  name: 'audit',",
      '  capacity: Infinity,',
      '})',
    ],
    [[4, 13, 'Infinity']],
  ),
  invalid1(
    'with flagConcurrency an unbounded concurrency option is reported',
    ["all(jobs, { concurrency: 'unbounded' })", 'all(tasks, { concurrency: Infinity })'],
    [
      [1, 26, "'unbounded'"],
      [2, 27, 'Infinity'],
    ],
    { options: flag },
  ),
  invalid1(
    'the same report on a second run of the same source',
    ["const mail = channel({ capacity: Infinity, name: 'mail' })"],
    [[1, 34, 'Infinity']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['const jobs = topic({ capacity: Infinity })'],
    [[1, 32, 'Infinity']],
    { head: HEAD_NO_JOBS },
  ),
];

runRuleCases(NAME, noUnboundedCapacityRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unbounded-capacity options', () => {
  it('[no-unbounded-capacity] accepts no option and flagConcurrency', () => {
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [{ flagConcurrency: true }])).toBe(true);
  });
  it('[no-unbounded-capacity] rejects a string value and an unknown key', () => {
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [{ flagConcurrency: 'yes' }])).toBe(false);
    expect(acceptsOptions(NAME, noUnboundedCapacityRule, [{ flagCapacity: true }])).toBe(false);
  });
});
