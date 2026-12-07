# migrate-time: shapes that were rewritten into broken code (T-1375, found by the T-1253 differential probe)

Spec: `packages/lint/test/rules/migrate-time-wrong-rewrites.spec.ts`. Unit tests are generated from this description.

Evidence (T-1253 probe, behaviour already on main before that refactor): `Duration.seconds(...a)` became `(...a) * 1_000` (and `Duration.millis(...a)` became `...a`); `use(TestClock.adjust(Duration.toMillis))` became `clock.advance(Duration.toMillis)`, a function passed where milliseconds are due; `use(TestClock.adjust(Effect.sleep(10)))` first had its sleep rewritten to an op and then became `clock.advance(op(...)(...))`; a deps entry `clock: () => other()` was copied into the runtime factory call as `{ clock: other() }`, although `other()` is not known to be a clock, and the entry also stayed in the map.

Rule of thumb: when the rule cannot tell what the source means, it reports a fallback with no fix (the message ends with the guide link `#time`) and the text stays as written. It never writes code that does not parse or that passes a non-duration to a mover.

```gherkin
Feature: migrate-time never turns an unreadable time shape into broken code
  As a developer running the codemod
  I want a shape the rule cannot read to stay as written with a report
  So that I fix it by hand instead of debugging code the codemod broke

  Background:
    Given a file that imports `Clock`, `Duration`, `Effect`, `Layer` and `TestClock` from 'effect'

  # invalid: the duration constructor
  Scenario: a unit constructor with a spread argument is a fallback
    Given `const t = Duration.seconds(...a);`
    When the rule runs with --fix
    Then it reports `fallbackDuration` at the call
    And the text does not change

  Scenario: a millis constructor with a spread argument is a fallback
    Given `const t = Duration.millis(...a);`
    When the rule runs with --fix
    Then it reports `fallbackDuration` and the text does not change

  Scenario: a unit constructor with no argument or with extra arguments is a fallback
    Given `Duration.minutes()` and `Duration.seconds(1, 2)`
    When the rule runs with --fix
    Then each call reports `fallbackDuration` and the text does not change

  Scenario: a sleep of a spread duration keeps both calls
    Given `const nap = Effect.sleep(Duration.seconds(...a));`
    When the rule runs with --fix
    Then it reports `fallbackClock` at the sleep and `fallbackDuration` at the constructor
    And the text does not change

  # invalid: the argument of a mover is not a duration
  Scenario: a mover of a function reference is a fallback
    Given a file with one `fakeClock(...)` binding and `await use(TestClock.adjust(Duration.toMillis))` in an op body
    When the rule runs with --fix
    Then it reports `fallbackClock` at the adjust call and the text does not change

  Scenario: a sleep of a function reference is a fallback
    Given `const nap = Effect.sleep(Duration.toMillis);`
    When the rule runs with --fix
    Then it reports `fallbackClock` and the text does not change

  Scenario: a mover of an effect is a fallback, while the inner sleep is still rewritten on its own
    Given a file with one `fakeClock(...)` binding and `await use(TestClock.adjust(Effect.sleep(10)))` in an op body
    When the rule runs with --fix
    Then it reports `fallbackClock` at the adjust call
    And only the inner sleep becomes an op; the adjust call and its `use` stay

  Scenario: a mover of a migrated op stays a fallback on the next pass (exceptional, pass order)
    Given the output of the scenario above, `await use(TestClock.adjust(op(...)(async ({ sleep }) => { await sleep(10); })))`
    When the rule runs with --fix again
    Then it reports `fallbackClock` and the text does not change

  # invalid: a clock entry that is not known to be a clock
  Scenario: a clock entry whose body is not a known clock is not moved to the runtime factory
    Given `runtimeFactoryImports: ['makeRuntime']` and `function f() { const deps = { clock: () => other() }; return makeRuntime(layer); }`
    When the rule runs with --fix
    Then it reports `fallbackClock` at the entry
    And neither the entry nor the factory call changes

  Scenario: an unknown clock entry next to a factory call that already has options is reported, not removed
    Given `function f() { const deps = { clock: () => other(), a: 1 }; return makeRuntime(layer, { clock: fakeClock({ now: 0 }) }); }`
    When the rule runs with --fix
    Then it reports `fallbackClock` at the entry and the text does not change

  # valid: what keeps working
  Scenario: a constructor with one plain argument is still rewritten
    Given `const t = Duration.seconds(a);`
    When the rule runs with --fix
    Then it becomes `const t = a * 1_000;`

  Scenario: a mover of a toMillis call still waits for the inner rewrite and then moves the clock
    Given a file with one `fakeClock(...)` binding and `await use(TestClock.adjust(Duration.toMillis(d)))` in an op body
    When the rule runs with --fix twice
    Then the result is `await clock.advance(d)` in an op body without `use`

  Scenario: a fixture clock entry still moves to the runtime factory (T-1360 unchanged)
    Given `function f() { const deps = { clock: () => fakeClock({ now: 0 }) }; return makeRuntime(layer); }`
    When the rule runs with --fix
    Then the factory call becomes `makeRuntime(layer, { clock: fakeClock({ now: 0 }) })`

  Scenario: an unknown clock entry without a runtime factory call stays silent (T-1333 unchanged)
    Given `function f() { const deps = { clock: () => other() }; return deps; }` with the factory option set
    Then nothing is reported
```
