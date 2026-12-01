# Feature: duration conversion never writes a spread or a guessed operand (T-1380)

Task: [T-1380](../../tasks/T-1380-GAP-lint-kit-duration-spread.md). Spec: `packages/lint/test/rules/kit-duration-spread.spec.ts`.

```gherkin
Feature: the shared duration conversion never turns an unreadable constructor call into broken code
  As a developer running the codemod
  I want a duration constructor the rules cannot read to stay as written with a report
  So that I never get `(...a) * 1_000`, which does not parse

  # kit: durationToMs
  # valid
  Scenario: a constructor with one plain argument is still converted
    Given `Duration.seconds(n)`
    When it is converted to milliseconds
    Then the text is `n * 1_000`

  # invalid
  Scenario: a constructor with a spread argument has no conversion
    Given `Duration.seconds(...a)` or `Duration.millis(...a)`
    When it is converted to milliseconds
    Then there is no conversion

  Scenario: a constructor with no argument or with extra arguments has no conversion
    Given `Duration.minutes()` or `Duration.seconds(1, 2)`
    When it is converted to milliseconds
    Then there is no conversion

  # exceptional
  Scenario: a spread of an array literal is not unpacked
    Given `Duration.hours(...[1])`
    When it is converted to milliseconds
    Then there is no conversion and nothing throws

  # callers: each one falls back with its own existing message
  Scenario: migrate-concurrency, a timeout with a spread duration is a fallback
    Given `Effect.timeout(x, Duration.seconds(...a))`
    When the rule runs with --fix
    Then it reports `fallbackTimeoutShape` and the text does not change

  Scenario: migrate-concurrency, a timeoutOrElse with a spread duration option is a fallback
    Given `Effect.timeoutOrElse(x, { duration: Duration.seconds(...a), orElse: () => Effect.succeed(null) })`
    When the rule runs with --fix
    Then it reports `fallbackTimeoutShape` and the text does not change

  Scenario: migrate-concurrency, a timeout with a duration of no argument is a fallback
    Given `Effect.timeout(x, Duration.seconds())`
    When the rule runs with --fix
    Then it reports `fallbackTimeoutShape` and the text does not change

  Scenario: migrate-concurrency, a timeout with one plain duration argument is still rewritten
    Given `Effect.timeout(x, Duration.seconds(n))`
    When the rule runs with --fix
    Then it becomes `timeout(x, n * 1_000)`

  Scenario: migrate-schedule, a spaced schedule of a spread duration is a fallback
    Given `Effect.retry(x, { times: 1, schedule: Schedule.spaced(Duration.seconds(...a)) })`
    When the rule runs with --fix
    Then it reports `fallbackDuration` and the text does not change

  Scenario: migrate-cache, a constant time to live of a spread duration is a fallback
    Given `Cache.make({ lookup: fetchItem, timeToLive: Duration.seconds(...a) })`
    When the rule runs with --fix
    Then it reports the rule's time-to-live fallback and the text does not change

  Scenario: migrate-cache, a time-to-live callback returning a spread duration is a fallback
    Given `Cache.make({ lookup: fetchItem, timeToLive: (exit) => Duration.seconds(...a) })`
    When the rule runs with --fix
    Then it reports `fallbackTtl` and the text does not change

  Scenario: migrate-gen, a sleep of a spread duration in a generator is a fallback
    Given `Effect.gen(function* () { yield* Effect.sleep(Duration.seconds(...a)); })`
    When the rule runs with --fix
    Then it reports the rule's yield fallback and the text does not change
```
