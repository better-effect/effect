# migrate-time: derived Clock fixture layer (T-1315)

Specs: [migrate-time.spec.ts](../../../packages/lint/test/rules/migrate-time.spec.ts), [codemod.spec.ts](../../../packages/cli/test/codemod.spec.ts), parity fixture `tools/fixtures/lint-parity/migrate/{src,expected}/clock.ts`.

```gherkin
Feature: A test clock built from the real clock becomes fakeClock (T-1315)
  As a developer migrating a test fixture that pins the wall time
  I want `Layer.effect(Clock.Clock, Effect.map(Clock.Clock, (real) => ({ ... })))` rewritten to a fake clock
  So that the fixture stops being a fallback and the run gets `{ clock }`

  Scenario: the pinned clock helper becomes fakeClock
    Given a helper whose layer pins the wall time in both millisecond members, derives the nanosecond members and delegates monotonic time and sleep to the real clock
    When migrate-time runs with --fix
    Then the whole `Layer.effect(...)` call is `fakeClock({ now: <time>, sleep: 'real' })`
    And the `Clock.Clock` references inside it report nothing

  Scenario: the pinned time was already rewritten by another rule
    Given `currentTimeMillis` is a migrated op that returns the constant, or only the unsafe thunk pins it
    When migrate-time runs with --fix
    Then the result is the same fakeClock call

  Scenario: the rewrite is stable
    Given the fakeClock output
    When the rule runs again
    Then nothing is reported

  Scenario: a layer that is not a plain pin stays a fallback (exceptional)
    Given a wall time read from `Date.now()`, two pinned members that differ, a sleep that does not delegate, an unknown member, no pinned member or a spread in the mapper
    When migrate-time runs
    Then `fallbackClock` is reported once at the layer call and the text does not change

  Scenario: Effect.map over the clock outside a layer (exceptional)
    Given `Effect.map(Clock.Clock, (real) => real)` alone
    Then `fallbackClock` is still reported at each `Clock.Clock` reference

  Scenario: the codemod reaches the fake clock with no residual site
    Given the helper in a file
    When the codemod runs with the real rules, twice
    Then the first run leaves `fakeClock({ now: nowMs, sleep: 'real' })`, no residual site and a mapped draft key
    And the second run changes nothing
```
