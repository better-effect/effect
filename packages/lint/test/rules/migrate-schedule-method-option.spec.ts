/*
# Feature: migrate-schedule reads only plain option entries (T-1374)

```gherkin
Feature: an Effect retry or repeat option that is not a plain `key: value` entry is a fallback, never broken code

  Background:
    Given a file that imports `Effect` and `Schedule` from 'effect'
    And the rule `@better-effect/migrate-schedule` runs with --fix

  # valid
  Scenario: a count computed by an expression is copied
    Given `Effect.retry(x, { times: fn() })`
    Then it reports `autoRetry`
    And the output is `retry(x, { times: fn(), retryOnError: () => true })`

  # valid
  Scenario: a shorthand count is copied as a value
    Given `Effect.retry(x, { times })`
    Then it reports `autoRetry`
    And the output is `retry(x, { times: times, retryOnError: () => true })`

  # invalid
  Scenario: a count written as a method is a fallback
    Given `Effect.retry(x, { times() { return 2; } })` or the same option on `Effect.repeat`
    Then it reports `fallbackSchedule`
    And the text does not change

  # invalid
  Scenario: a count written as an accessor is a fallback
    Given `Effect.retry(x, { get times() { return 2; } })` or `{ set times(v) {} }`
    Then it reports `fallbackSchedule`
    And the text does not change

  # invalid
  Scenario: a count written as a function value is a fallback
    Given `Effect.retry(x, { times: () => 2 })` or `{ times: function () { return 2; } }`
    Then it reports `fallbackSchedule`
    And the text does not change

  # invalid
  Scenario: a computed count key is a fallback, with or without a method
    Given `Effect.retry(x, { ['times']: 2 })` or `{ ['times']() { return 2; } }`
    Then it reports `fallbackSchedule`
    And the text does not change

  # invalid
  Scenario: a filter written as a method is a fallback even next to a bound
    Given `Effect.retry(x, { times: 2, while(e) { return e.transient; } })`
    Then it reports `fallbackSchedule`
    And the text does not change

  # exceptional
  Scenario: a schedule method that returns a fixed schedule reports both calls and changes nothing
    Given `Effect.retry(x, { schedule() { return Schedule.fixed(10); } })`
    Then it reports `fallbackSchedule` on the retry call and on `Schedule.fixed`
    And the text does not change

  # exceptional
  Scenario: the three hosts agree on method options
    Given the lint-parity fixture with a method count, a getter count and a computed count `fn()`
    Then ESLint, oxlint and rslint report the same findings
    And their fixed files are identical, with only the `fn()` call rewritten
```

The last scenario is covered by the lint-parity fixture `tools/fixtures/lint-parity/migrate/src/schedule-method-option.ts`.

Unit tests are generated from this BDD description.
*/

import { runRuleCases } from '../harness.ts';
import type { InvalidCase } from '../harness.ts';
import { report } from '../support/cases.ts';
import { migrateScheduleRule } from '../../src/rules/migrate-schedule.ts';

const HEADER = "import { Effect, Schedule } from 'effect';\n";
const withHeader = (code: string): string => `${HEADER}${code}`;

/** A case the rule reports as `fallbackSchedule` and leaves unchanged. */
const fallback = (name: string, code: string): InvalidCase => ({
  name: `[migrate-schedule] ${name}`,
  code: withHeader(code),
  errors: [report('fallbackSchedule')],
  output: null,
});

const invalid: InvalidCase[] = [
  {
    name: '[migrate-schedule] a count computed by an expression is copied',
    code: withHeader('Effect.retry(x, { times: fn() });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: fn(), retryOnError: () => true });'),
  },
  {
    name: '[migrate-schedule] a shorthand count is copied as a value',
    code: withHeader('Effect.retry(x, { times });'),
    errors: [report('autoRetry')],
    output: withHeader('retry(x, { times: times, retryOnError: () => true });'),
  },
  fallback('a count written as a method', 'Effect.retry(x, { times() { return 2; } });'),
  fallback('a count method on repeat', 'Effect.repeat(x, { times() { return 2; } });'),
  fallback('a count written as a getter', 'Effect.retry(x, { get times() { return 2; } });'),
  fallback('a count written as a setter', 'Effect.retry(x, { set times(v) {} });'),
  fallback('a count written as an arrow value', 'Effect.retry(x, { times: () => 2 });'),
  fallback(
    'a count written as a function value',
    'Effect.retry(x, { times: function () { return 2; } });',
  ),
  fallback('a computed count key', "Effect.retry(x, { ['times']: 2 });"),
  fallback('a computed count method', "Effect.retry(x, { ['times']() { return 2; } });"),
  fallback(
    'a filter written as a method next to a bound',
    'Effect.retry(x, { times: 2, while(e) { return e.transient; } });',
  ),
  {
    name: '[migrate-schedule] a schedule method that returns a fixed schedule',
    code: withHeader('Effect.retry(x, { schedule() { return Schedule.fixed(10); } });'),
    errors: [report('fallbackSchedule'), report('fallbackSchedule')],
    output: null,
  },
];

runRuleCases(
  'migrate-schedule',
  migrateScheduleRule,
  { valid: [], invalid },
  { hosts: ['eslint', 'oxlint'] },
);
