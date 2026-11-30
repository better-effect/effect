/*
# yagni-effect/no-instant-network-retry

Enforcer rule, phase 3 (catalogue A4 new, DL-33; DV-16, QG-10 guarantee G7). `retry(op, { times })` repeats a failed op at once: by DL-33 the core retry has NO default wait unless `delay` or `policy` is given (REPLAN-tooling §C-RETRY). For a network call that means a failing service is hit again immediately, `times` times in a row. The migration of Effect's schedules keeps that behaviour on purpose (literal translation, SP-05), so this rule reports it and a person decides on a delay.

Status of the API: `retry` and its options (`times`, `delay`, `policy`, `retryIf`, `retryOnError`) are core wave A (T-700..T-702); `exponential({ base, factor, max })` is wave B (T-720..T-722). The message only mentions `delay` and `policy`, so it is true in both waves.

Rule contract:
- Severity `warn` (DV-16 "warning"; catalogue row `no-instant-network-retry`; presets `recommended`, `strict`, `migrate-from-effect`). Mode `syntax-subset`: pure syntax, no type information; it recognises network calls by name inside the same file, so it is a heuristic with a documented blind spot (ops defined in other files). Identical on oxlint, ESLint and rslint. Fix kind `none`: the delay value is a policy decision.
- Message id `instantNetworkRetry`, reported on the `retry(...)` call (start at the callee). The catalogue row holds the wording under the placeholder id `found`; T-814 renames it and refines the fix. Text: "A retry of a network call has no delay, so a failing service is hit again at once. Fix: Add `delay: <milliseconds>` or a `policy` to the retry options".
- Recognised call: callee is `retry` imported from `@better-effect/core` (aliases and namespace members followed).
- Missing wait: the second argument is absent, or an object literal with no `delay` and no `policy` property and no spread element. `delay: 0` (numeric literal zero) counts as no wait and is reported. Options that are not an object literal (identifier, call) are never reported: the rule cannot know.
- Network target (first argument): (a) an airlock call (`airlock(...)(cb)`, a call of an identifier bound by `const x = airlock(...)` in the same file, or of an identifier imported from a module path with a directory named `airlocks`); (b) an op expression `op(...)(body)` written inline whose body calls a network function; (c) an identifier that the same file binds with `const name = op(...)(body)` where the body calls a network function; (d) a call of such an identifier (`retry(loadUser(id), ...)` where `loadUser` is bound by (c) as an op factory with parameters).
- Network function (option `networkCalls`, array of names, exported default `DEFAULT_NETWORK_CALLS = ['fetch', 'send', 'request']`): a call of an identifier with that name, or of a member whose property has that name (`client.send(...)`, `http.request(...)`, `fetch(...)`). A custom array replaces the default.
- Not reported: a target that is a pure computation op (no network function call in its body), a `retry` from another library, a `retry` with `delay` or `policy`.

```gherkin
@rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16 @enforcer
Feature: yagni-effect/no-instant-network-retry

  Background:
    Given the rule "yagni-effect/no-instant-network-retry" is enabled at severity warn
    And the file under lint is "src/sample.ts"
    And the host is any of oxlint, ESLint or rslint
    And "op", "airlock" and "retry" are imported from "@better-effect/core"

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: retry of an inline airlock around fetch without a delay
    Given the source
      """ts
      const r = retry(airlock({ classify })((signal) => fetch(url, { signal })), { times: 3 })
      """
    When the rule runs
    Then it reports instantNetworkRetry at 1:11 covering "retry("
    And no fix and no suggestion is offered

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: retry with no options at all
    Given "pg" is bound by "const pg = airlock({ classify })" in the same file
    And the source
      """ts
      const r = retry(pg((signal) => query(signal)))
      """
    When the rule runs
    Then it reports instantNetworkRetry at 1:11 covering "retry("

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: an op bound in the same file whose body calls fetch
    Given the source
      """ts
      const fetchUser = op()(async ({ signal }) => {
        const res = await fetch(url, { signal })
        return res.json()
      })
      const r = retry(fetchUser, { times: 2 })
      """
    When the rule runs
    Then it reports instantNetworkRetry at 5:11 covering "retry("

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: a call of an op factory whose body sends an SDK command
    Given the source
      """ts
      const loadItem = (id: string) => op()(async ({ signal }) => client.send(cmd(id), { abortSignal: signal }))
      const r = retry(loadItem('a'), { times: 2 })
      """
    When the rule runs
    Then it reports instantNetworkRetry at 2:11 covering "retry("

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: an inline op that calls http.request
    Given the source
      """ts
      const r = retry(op()(async () => http.request(opts)), { times: 2 })
      """
    When the rule runs
    Then it reports instantNetworkRetry at 1:11 covering "retry("

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: delay zero is still an instant retry
    Given the source
      """ts
      const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, delay: 0 })
      """
    When the rule runs
    Then it reports instantNetworkRetry at 1:11 covering "retry("

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: retry with a delay is valid
    Given the source
      """ts
      const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, delay: 250 })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: retry with a policy is valid
    Given the source
      """ts
      const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, policy })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4
  Scenario: retry of a pure computation op is valid
    Given the source
      """ts
      const compute = op()(async () => heavyMath(7))
      const r = retry(compute, { times: 3 })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4
  Scenario: an options identifier or a spread is valid, the rule cannot know
    Given the source
      """ts
      const a = retry(airlock({ classify })(() => fetch(url)), options)
      const b = retry(airlock({ classify })(() => fetch(url)), { times: 2, ...waits })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4
  Scenario: a target defined in another file is not followed
    Given "loadRemote" is bound by "import { loadRemote } from './remote.ts'"
    And the source
      """ts
      const r = retry(loadRemote, { times: 3 })
      """
    When the rule runs
    Then it reports nothing
    And this is the documented blind spot of the syntax-subset mode

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4
  Scenario: a retry function from another library is valid
    Given "retry" is imported from "p-retry"
    And the source
      """ts
      const r = retry(() => fetch(url), { retries: 3 })
      """
    When the rule runs
    Then it reports nothing

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: the networkCalls option replaces the default function names
    Given the rule option { networkCalls: ['query'] }
    And the source
      """ts
      const a = retry(op()(async () => db.query(sql)), { times: 2 })
      const b = retry(op()(async () => fetch(url)), { times: 2 })
      """
    When the rule runs
    Then it reports instantNetworkRetry at 1:11 covering "retry("
    And it does not report line 2

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4
  Scenario: an invalid option value is rejected by the schema
    Given the rule option { networkCalls: 'fetch' }
    When the rule is configured
    Then the host reports a configuration error for the rule schema

  @fix:none @rule:no-instant-network-retry @phase3 @catalogue:A4 @DV-16
  Scenario: identical results on all hosts, no type information, idempotent
    Given the source
      """ts
      const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3 })
      """
    When the rule runs on oxlint, on ESLint without a type-aware parser and on rslint
    Then every host reports instantNetworkRetry at 1:11 covering "retry(" with the same message text
    And no host crashes or needs type information
    And running the rule again on the unchanged source gives the same report
    And the output of a --fix run equals the source, because the rule has no fix

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { runRuleCases } from '../harness.ts';
import type { InvalidCase, ValidCase } from '../harness.ts';
import { reportAt } from '../support/cases.ts';
import { acceptsOptions } from '../support/options.ts';
import {
  DEFAULT_NETWORK_CALLS,
  noInstantNetworkRetryRule,
} from '../../src/rules/no-instant-network-retry.ts';

// The rule is syntax-subset and has no fix and no suggestion (`output: null`, no `suggestions` key). The feature
// shows each source without its import line (stated in the Background); every case prepends it (`head`) and the
// positions below are the feature's positions shifted by the head length. The option scenario runs through the
// ESLint `Linter` (`support/options.ts`). No typed table.
const lines = (...rows: string[]): string => rows.join('\n');

const HEAD = ["import { airlock, op, retry } from '@better-effect/core';"];

function valid1(name: string, body: readonly string[], head: readonly string[] = HEAD): ValidCase {
  return { name: `[no-instant-network-retry] ${name}`, code: lines(...head, ...body) };
}

function invalid1(
  name: string,
  body: readonly string[],
  at: readonly (readonly [number, number])[],
  extra: { readonly head?: readonly string[]; readonly options?: unknown[] } = {},
): InvalidCase {
  const head = extra.head ?? HEAD;
  return {
    name: `[no-instant-network-retry] ${name}`,
    code: lines(...head, ...body),
    ...(extra.options === undefined ? {} : { options: extra.options }),
    errors: at.map(([line, column]) => reportAt('instantNetworkRetry', head.length + line, column)),
    output: null,
  };
}

const valid: ValidCase[] = [
  valid1('retry with a delay is valid', [
    'const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, delay: 250 })',
  ]),
  valid1('retry with a policy is valid', [
    'const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, policy })',
  ]),
  valid1('retry of a pure computation op is valid', [
    'const compute = op()(async () => heavyMath(7))',
    'const r = retry(compute, { times: 3 })',
  ]),
  valid1('an options identifier or a spread is valid, the rule cannot know', [
    'const a = retry(airlock({ classify })(() => fetch(url)), options)',
    'const b = retry(airlock({ classify })(() => fetch(url)), { times: 2, ...waits })',
  ]),
  valid1(
    'a target defined in another file is not followed',
    ['const r = retry(loadRemote, { times: 3 })'],
    [HEAD[0] ?? '', "import { loadRemote } from './remote.ts';"],
  ),
  valid1(
    'a retry function from another library is valid',
    ['const r = retry(() => fetch(url), { retries: 3 })'],
    ["import { retry } from 'p-retry';"],
  ),
];

const invalid: InvalidCase[] = [
  invalid1(
    'retry of an inline airlock around fetch without a delay',
    ['const r = retry(airlock({ classify })((signal) => fetch(url, { signal })), { times: 3 })'],
    [[1, 11]],
  ),
  invalid1(
    'retry with no options at all',
    ['const pg = airlock({ classify })', 'const r = retry(pg((signal) => query(signal)))'],
    [[2, 11]],
  ),
  invalid1(
    'an op bound in the same file whose body calls fetch',
    [
      'const fetchUser = op()(async ({ signal }) => {',
      '  const res = await fetch(url, { signal })',
      '  return res.json()',
      '})',
      'const r = retry(fetchUser, { times: 2 })',
    ],
    [[5, 11]],
  ),
  invalid1(
    'a call of an op factory whose body sends an SDK command',
    [
      'const loadItem = (id: string) => op()(async ({ signal }) => client.send(cmd(id), { abortSignal: signal }))',
      "const r = retry(loadItem('a'), { times: 2 })",
    ],
    [[2, 11]],
  ),
  invalid1(
    'an inline op that calls http.request',
    ['const r = retry(op()(async () => http.request(opts)), { times: 2 })'],
    [[1, 11]],
  ),
  invalid1(
    'delay zero is still an instant retry',
    ['const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3, delay: 0 })'],
    [[1, 11]],
  ),
  invalid1(
    'the networkCalls option replaces the default function names',
    [
      'const a = retry(op()(async () => db.query(sql)), { times: 2 })',
      'const b = retry(op()(async () => fetch(url)), { times: 2 })',
    ],
    [[1, 11]],
    { options: [{ networkCalls: ['query'] }] },
  ),
  invalid1(
    'identical results on all hosts, no type information, idempotent',
    ['const r = retry(airlock({ classify })((signal) => fetch(url)), { times: 3 })'],
    [[1, 11]],
  ),
];

runRuleCases(
  'no-instant-network-retry',
  noInstantNetworkRetryRule,
  { valid, invalid },
  { hosts: ['eslint', 'oxlint'] },
);

describe('no-instant-network-retry options', () => {
  it('[no-instant-network-retry] the exported default lists the documented network calls', () => {
    expect(DEFAULT_NETWORK_CALLS).toEqual(['fetch', 'send', 'request']);
  });

  it('[no-instant-network-retry] a valid option value is accepted', () => {
    expect(
      acceptsOptions('no-instant-network-retry', noInstantNetworkRetryRule, [
        { networkCalls: ['query'] },
      ]),
    ).toBe(true);
  });

  it('[no-instant-network-retry] an invalid option value is rejected by the schema', () => {
    expect(
      acceptsOptions('no-instant-network-retry', noInstantNetworkRetryRule, [
        { networkCalls: 'fetch' },
      ]),
    ).toBe(false);
  });
});
