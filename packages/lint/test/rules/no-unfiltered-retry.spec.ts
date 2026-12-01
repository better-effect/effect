/*
# @better-effect/no-unfiltered-retry

Enforcer rule, backlog batch D (plan row #22, QG-10 guarantee G1, S-schedule-06, DL-33; task T-958). `retry` re-runs an op after a typed failure. Without `retryOnError` it retries every typed failure, including permanent ones such as `NotFound` or `Forbidden`, which only burns time and load before the same failure is returned. Migrated code that really wants to retry everything writes `retryOnError: () => true` (SP-05): an explicit choice, valid. `retryIf` is the filter on an ok VALUE (D-s2-01), not on failures, so it does not count as a failure filter.

Rule contract:
- Severity `warn` (catalogue row `no-unfiltered-retry`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax`: no type information, identical on oxlint, ESLint and rslint. Fix kind `none`: which failures are transient is domain knowledge.
- Message id `unfilteredRetry`, reported on the `retry(...)` call expression (start at the callee). Text (catalogue): "`retry` without `retryOnError` retries permanent failures such as `NotFound`. Fix: Add `retryOnError` with the names of the transient errors".
- Recognised call: the callee is `retry` imported from a `@better-effect/*` module (aliases and namespace members followed), anywhere in the file (inside or outside an op body). Flagged when the second argument is missing, or is an object literal that has no property named `retryOnError` (plain key, string-literal key or shorthand; the value is not inspected) and contains no spread element.
- Not reported: an options argument that is not an object literal (identifier, call result, conditional: syntax cannot see inside), an object literal with a spread element, an object literal that has `retryOnError` with any value (a tag, a list of tags, a predicate, `() => true`, even `undefined`), `retry` of another library or a local function of that name.
- A key `retryIf`, `delay`, `policy`, `times` or `onAttempt` does not count as a filter.
- H7 (T-1127, DL-58): failures are classified by `name` (`class NotFound extends NamedError('NotFound')<...> {}`, read as `e.name`); a `retryOnError` that lists names or reads `e.name` is a filter like any other value. A legacy predicate reading `e._tag` is still a filter and is not reported. The rule never inspects the value.
- Computed keys (T-1127): an object literal key written in brackets with a string literal (`['retryOnError']`) counts as that key. A bracketed key that is not a string literal (`[key]`) may be anything, so such an options object is not inspected and nothing is reported. A bracketed literal for another key (`['delay']`) is still not a filter.
- No options.

```gherkin
@rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33 @enforcer
Feature: @better-effect/no-unfiltered-retry

  Background:
    Given the rule "@better-effect/no-unfiltered-retry" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of ESLint 10, oxlint or rslint
    And "retry" is imported from "@better-effect/schedule"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: retry with a count only
    Given the source
      """ts
      retry(load, { times: 3 })
      """
    When the rule runs
    Then it reports unfilteredRetry at 1:1 covering "retry(load, { times: 3 })"
    And the report has no suggestions

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: retryIf filters ok values, not failures, so the retry stays unfiltered
    Given the source
      """ts
      const poll = retry(load, { times: 3, retryIf: (v) => v.empty })
      """
    When the rule runs
    Then it reports unfilteredRetry at 1:14 covering "retry(load, { times: 3, retryIf: (v) => v.empty })"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: retry with a delay or a policy but no failure filter
    Given the source
      """ts
      retry(load, { times: 2, delay: 200 })
      retry(save, { policy: (info) => (info.attempt < 4 ? 500 : undefined) })
      """
    When the rule runs
    Then it reports unfilteredRetry at 1:1 covering "retry(load, { times: 2, delay: 200 })"
    And it reports unfilteredRetry at 2:1 covering "retry(save, { policy: (info) => (info.attempt < 4 ? 500 : undefined) })"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: retry with no options at all
    Given the source
      """ts
      export const resilient = retry(load)
      """
    When the rule runs
    Then it reports unfilteredRetry at 1:26 covering "retry(load)"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: a retry inside an op body is checked the same way
    Given "op" is imported from "@better-effect/core"
    And the source
      """ts
      op()(async ({ use }) => {
        return await use(retry(fetchUser, { times: 5, delay: 100 }))
      })
      """
    When the rule runs
    Then it reports unfilteredRetry at 2:20 covering "retry(fetchUser, { times: 5, delay: 100 })"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: retry reached through an alias or a namespace member is followed
    Given "retry" is imported as "again" from "@better-effect/schedule"
    And "schedule" is imported as a namespace from "@better-effect/schedule"
    And the source
      """ts
      again(load, { times: 3 })
      schedule.retry(save, { times: 3 })
      """
    When the rule runs
    Then it reports unfilteredRetry at 1:1 covering "again(load, { times: 3 })"
    And it reports unfilteredRetry at 2:1 covering "schedule.retry(save, { times: 3 })"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: a tag, a list of tags or a predicate as retryOnError is valid
    Given the source
      """ts
      retry(load, { times: 3, retryOnError: 'TimeoutLimitError' })
      retry(load, { times: 3, retryOnError: ['TimeoutLimitError', 'Throttled'] })
      retry(load, { times: 3, retryOnError: (e) => e._tag !== 'NotFound' })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: an explicit retry-everything predicate is a deliberate choice
    Given the source
      """ts
      retry(load, { times: 3, retryOnError: () => true })
      """
    When the rule runs
    Then it reports nothing
    And this is the form that the migration from Effect writes (SP-05)

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: shorthand and string-literal keys count as the filter
    Given the source
      """ts
      retry(load, { times: 3, retryOnError })
      retry(save, { times: 3, 'retryOnError': isTransient })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: options held in a variable, built by a call or spread are not inspected
    Given the source
      """ts
      retry(load, options)
      retry(load, makeOptions())
      retry(load, { times: 3, ...shared })
      """
    When the rule runs
    Then it reports nothing
    And syntax alone cannot see what "options", "makeOptions()" and "shared" contain

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: a retry function of another library is valid
    Given "retry" is imported from "some-retry-lib"
    And the source
      """ts
      retry(load, { times: 3 })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: a local function named retry shadows the import
    Given the source
      """ts
      function run(retry) {
        return retry(load, { times: 2 })
      }
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-58
  Scenario: H7 name-based filters are valid
    Given "NamedError" is imported from "@better-effect/core"
    And the source
      """ts
      class NotFound extends NamedError('NotFound')<{}> {}
      retry(load, { times: 3, retryOnError: (e) => e.name !== 'NotFound' })
      retry(load, { times: 3, retryOnError: ['TimeoutLimitError', 'Throttled'] })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-58
  Scenario: a legacy predicate reading the old discriminant is still a filter
    Given the source
      """ts
      retry(load, { times: 3, retryOnError: (e) => e._tag === 'TimeoutLimitError' })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-58
  Scenario: H7 code with no failure filter is reported
    Given "NamedError" is imported from "@better-effect/core"
    And the source
      """ts
      class NotFound extends NamedError('NotFound')<{}> {}
      export const robust = retry(load, { times: 3, delay: 100 })
      """
    When the rule runs
    Then it reports unfilteredRetry at 2:23 covering "retry(load, { times: 3, delay: 100 })"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-58
  Scenario: a bracketed string-literal key counts as the filter
    Given the source
      """ts
      retry(load, { times: 3, ['retryOnError']: isTransient })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-58
  Scenario: a bracketed key that is not a literal makes the options opaque
    Given the source
      """ts
      retry(load, { times: 3, [dynamicKey]: isTransient })
      """
    When the rule runs
    Then it reports nothing
    And syntax alone cannot tell which key "dynamicKey" holds

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-58
  Scenario: a bracketed literal for another key is not a filter
    Given the source
      """ts
      retry(load, { ['delay']: 200 })
      """
    When the rule runs
    Then it reports unfilteredRetry at 1:1 covering "retry(load, { ['delay']: 200 })"

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: the rule takes no options
    Given the rule option { tags: ['TimeoutLimitError'] }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: the same report on a second run of the same source
    Given the source
      """ts
      retry(sendMail, { times: 4, delay: 1_000 })
      """
    When the rule runs twice on the same source
    Then both runs report unfilteredRetry at 1:1 covering "retry(sendMail, { times: 4, delay: 1_000 })"
    And no fix or suggestion is offered in either run

  @fix:none @rule:no-unfiltered-retry @phase3 @catalogue:22 @DL-33
  Scenario: identical reports on all hosts, no type information
    Given the source
      """ts
      retry(sendSms, { times: 2 })
      """
    When the rule runs on ESLint 10 without a type-aware parser, on oxlint and on rslint
    Then every host reports unfilteredRetry at 1:1 covering "retry(sendSms, { times: 2 })" with the same message text
    And no host crashes or needs type information
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import type { ExpectedReport } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import { noUnfilteredRetryRule } from '../../src/rules/no-unfiltered-retry.ts';

// No fix and no suggestion (`output: null`, no `suggestions` key). The feature shows each source without imports
// (stated in the Background): every case prepends a head and the positions below are the feature's positions
// shifted by the head length. `retry` comes from `@better-effect/schedule`. Each expected report names the text it
// covers; `invalid1` checks that text at the position, so a wrong column fails at load. Syntax only.
const lines = (...rows: string[]): string => rows.join('\n');
const NAME = 'no-unfiltered-retry';

const DECLS = [
  'declare const load: unknown;',
  'declare const save: unknown;',
  'declare const fetchUser: unknown;',
  'declare const sendMail: unknown;',
  'declare const sendSms: unknown;',
  'declare const options: unknown;',
  'declare const shared: object;',
  'declare const retryOnError: unknown;',
  'declare function makeOptions(): unknown;',
  'declare function isTransient(error: unknown): boolean;',
];
const RETRY = "import { retry } from '@better-effect/schedule';";
const HEAD = [RETRY, ...DECLS];
const TAGGED_HEAD = [RETRY, "import { NamedError } from '@better-effect/core';", ...DECLS];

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
    return { messageId: 'unfilteredRetry', line: head.length + line, column };
  });
}

function invalid1(
  name: string,
  body: readonly string[],
  hits: readonly Hit[],
  head: readonly string[] = HEAD,
): InvalidCase {
  return {
    name: `[${NAME}] ${name}`,
    code: lines(...head, ...body),
    errors: reports(head, body, hits),
    output: null,
  };
}

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[${NAME}] ${name}`, code: lines(...head, ...body) };
}

const valid: ValidCase[] = [
  valid1('a tag, a list of tags or a predicate as retryOnError is valid', [
    "retry(load, { times: 3, retryOnError: 'TimeoutLimitError' })",
    "retry(load, { times: 3, retryOnError: ['TimeoutLimitError', 'Throttled'] })",
    "retry(load, { times: 3, retryOnError: (e) => e._tag !== 'NotFound' })",
  ]),
  valid1('an explicit retry-everything predicate is a deliberate choice', [
    'retry(load, { times: 3, retryOnError: () => true })',
  ]),
  valid1('shorthand and string-literal keys count as the filter', [
    'retry(load, { times: 3, retryOnError })',
    "retry(save, { times: 3, 'retryOnError': isTransient })",
  ]),
  valid1('options held in a variable, built by a call or spread are not inspected', [
    'retry(load, options)',
    'retry(load, makeOptions())',
    'retry(load, { times: 3, ...shared })',
  ]),
  valid1(
    'a retry function of another library is valid',
    ['retry(load, { times: 3 })'],
    ["import { retry } from 'some-retry-lib';", ...DECLS],
  ),
  valid1(
    'H7 name-based filters are valid',
    [
      "class NotFound extends NamedError('NotFound')<{}> {}",
      "retry(load, { times: 3, retryOnError: (e) => e.name !== 'NotFound' })",
      "retry(load, { times: 3, retryOnError: ['TimeoutLimitError', 'Throttled'] })",
    ],
    TAGGED_HEAD,
  ),
  valid1('a legacy predicate reading the old discriminant is still a filter', [
    "retry(load, { times: 3, retryOnError: (e) => e._tag === 'TimeoutLimitError' })",
  ]),
  valid1('a bracketed string-literal key counts as the filter', [
    "retry(load, { times: 3, ['retryOnError']: isTransient })",
  ]),
  valid1(
    'a bracketed key that is not a literal makes the options opaque',
    ['retry(load, { times: 3, [dynamicKey]: isTransient })'],
    [...HEAD, 'declare const dynamicKey: string;'],
  ),
  valid1('a local function named retry shadows the import', [
    'function run(retry) {',
    '  return retry(load, { times: 2 })',
    '}',
  ]),
];

const invalid: InvalidCase[] = [
  invalid1(
    'retry with a count only',
    ['retry(load, { times: 3 })'],
    [[1, 1, 'retry(load, { times: 3 })']],
  ),
  invalid1(
    'retryIf filters ok values, not failures, so the retry stays unfiltered',
    ['const poll = retry(load, { times: 3, retryIf: (v) => v.empty })'],
    [[1, 14, 'retry(load, { times: 3, retryIf: (v) => v.empty })']],
  ),
  invalid1(
    'retry with a delay or a policy but no failure filter',
    [
      'retry(load, { times: 2, delay: 200 })',
      'retry(save, { policy: (info) => (info.attempt < 4 ? 500 : undefined) })',
    ],
    [
      [1, 1, 'retry(load, { times: 2, delay: 200 })'],
      [2, 1, 'retry(save, { policy: (info) => (info.attempt < 4 ? 500 : undefined) })'],
    ],
  ),
  invalid1(
    'retry with no options at all',
    ['export const resilient = retry(load)'],
    [[1, 26, 'retry(load)']],
  ),
  invalid1(
    'a retry inside an op body is checked the same way',
    [
      'op()(async ({ use }) => {',
      '  return await use(retry(fetchUser, { times: 5, delay: 100 }))',
      '})',
    ],
    [[2, 20, 'retry(fetchUser, { times: 5, delay: 100 })']],
    [RETRY, "import { op } from '@better-effect/core';", ...DECLS],
  ),
  invalid1(
    'retry reached through an alias or a namespace member is followed',
    ['again(load, { times: 3 })', 'schedule.retry(save, { times: 3 })'],
    [
      [1, 1, 'again(load, { times: 3 })'],
      [2, 1, 'schedule.retry(save, { times: 3 })'],
    ],
    [
      "import { retry as again } from '@better-effect/schedule';",
      "import * as schedule from '@better-effect/schedule';",
      ...DECLS,
    ],
  ),
  invalid1(
    'H7 code with no failure filter is reported',
    [
      "class NotFound extends NamedError('NotFound')<{}> {}",
      'export const robust = retry(load, { times: 3, delay: 100 })',
    ],
    [[2, 23, 'retry(load, { times: 3, delay: 100 })']],
    TAGGED_HEAD,
  ),
  invalid1(
    'a bracketed literal for another key is not a filter',
    ["retry(load, { ['delay']: 200 })"],
    [[1, 1, "retry(load, { ['delay']: 200 })"]],
  ),
  invalid1(
    'the same report on a second run of the same source',
    ['retry(sendMail, { times: 4, delay: 1_000 })'],
    [[1, 1, 'retry(sendMail, { times: 4, delay: 1_000 })']],
  ),
  invalid1(
    'identical reports on all hosts, no type information',
    ['retry(sendSms, { times: 2 })'],
    [[1, 1, 'retry(sendSms, { times: 2 })']],
  ),
];

runRuleCases(NAME, noUnfilteredRetryRule, { valid, invalid }, { hosts: ['eslint', 'oxlint'] });

describe('no-unfiltered-retry options', () => {
  it('[no-unfiltered-retry] takes no options', () => {
    expect(acceptsOptions(NAME, noUnfilteredRetryRule, [])).toBe(true);
    expect(acceptsOptions(NAME, noUnfilteredRetryRule, [{ tags: ['TimeoutLimitError'] }])).toBe(
      false,
    );
  });
});
