# Feature: migrate-schedule reads only plain option entries (T-1374)

Specs: `packages/lint/test/rules/migrate-schedule-method-option.spec.ts`, lint-parity fixture `tools/fixtures/lint-parity/migrate/src/schedule-method-option.ts`. Unit tests are generated from this description.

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
