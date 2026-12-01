# migrate-services + migrate-time: a clock fixture inside a deps map (T-1333, router upgrade T-852 run 2)

Specs: `packages/lint/test/rules/migrate-services-clock-fixture.spec.ts`, `packages/lint/test/rules/migrate-time-clock-dep.spec.ts`, `packages/cli/test/codemod-clock-fixture.spec.ts`; parity fixture `tools/fixtures/lint-parity/migrate/{src,expected}/services-clock-fixture.ts` with its findings file. Unit tests are generated from this description.

Router evidence (read only, run 2 output d4a7b01): the test harness merged `Layer.mergeAll(Layer.succeed(RouterConfig, ...), ..., fixedClock(NOW_MS))`. After the run the helper was `fixedClock = (nowMs) => fakeClock({ now: nowMs, sleep: 'real' })` and the harness map ended in `...fixedClock(NOW_MS)`. A fake clock is an object of methods, not a map of factories, so `wire` threw `wire: factories must be functions` in all 9 handler tests, and tsc reported TS2345 at the spread.

Decision (H7: `test.d.ts` says a clock is passed per run, `run(op, deps, { clock })`; `wire.d.ts` has no clock for a map): a clock never joins a map by spread. The fixer writes it as a factory entry `clock: () => <the fixture>`, so `wire` builds and the clock stays reachable as the dependency `clock`. The fixer cannot reach the `run` that lives in another function, so the entry is reported once by `migrate-time` (`fallbackClock`, no fix) with the exact manual step: pass it as `run(op, deps, { clock })` and drop the entry. A "clock fixture" is an expression that is a `fakeClock(...)` call, a clock layer (`Layer.succeed(Clock.Clock, ...)`, `Layer.effect(Clock.Clock, ...)`, `TestClock.layer()`), a call of a same-file helper whose body is one of those, or a same-file constant bound to one.

```gherkin
Feature: a clock fixture in a layer merge is a factory entry, not a spread
  As a developer migrating a test harness that pins the wall time
  I want the clock to stay out of the spread part of the deps map
  So that `wire` accepts the map and the clock is still reported for the run

  Scenario: a helper that returns a clock layer, merged with a service (migrate-services)
    Given a same-file helper `fixedClock` whose body is `Layer.succeed(Clock.Clock, ...)` and `Layer.mergeAll(Layer.succeed(Store, impl), fixedClock(NOW_MS))`
    When migrate-services runs with --fix
    Then the merge is `{ store: () => impl, clock: () => fixedClock(NOW_MS) }`

  Scenario: a helper that already returns fakeClock (the form after migrate-time)
    Given `fixedClock = (n) => fakeClock({ now: n, sleep: 'real' })` and the same merge
    Then the merge holds `clock: () => fixedClock(NOW_MS)`

  Scenario: a fakeClock call written in the merge
    Given `Layer.mergeAll(a, fakeClock({ now: 1 }))`
    Then the merge is `{ ...a, clock: () => fakeClock({ now: 1 }) }`

  Scenario: a constant bound to a fake clock
    Given `const clock = fakeClock()` and `Layer.mergeAll(a, clock)`
    Then the merge is `{ ...a, clock: () => clock }`

  Scenario: a clock fixture as the operand of a pipe
    Given `base.pipe(Layer.provideMerge(fixedClock(1)))`
    Then the result is `{ ...base, clock: () => fixedClock(1) }`

  Scenario: a helper that is not a clock stays a spread (valid shape)
    Given `Layer.mergeAll(a, other(1))` where `other` returns some map
    Then the merge is `{ ...a, ...other(1) }`

  Scenario: a helper from another file stays a spread (exceptional, known limit)
    Given `fixedClock` imported from a relative module
    Then the merge is `{ ...a, ...fixedClock(1) }`, because the fixer cannot see what the helper returns

Feature: the clock entry is reported once for the run (migrate-time)
  Scenario: a clock factory entry in an object
    Given `{ a: () => 1, clock: () => fixedClock(NOW_MS) }` with a same-file clock helper
    When migrate-time runs
    Then it reports `fallbackClock` at the entry and the text does not change

  Scenario: any other `clock` property is not reported (valid)
    Given `{ clock: () => other() }`, `{ clock: 5 }` and `{ clock: fixedClock(1) }` (a value, not a factory)
    Then nothing is reported

  Scenario: the report does not depend on the fixer pass (idempotent)
    Given the output of migrate-services
    Then running migrate-services again changes nothing
```

```gherkin
Feature: the codemod makes a router-shaped harness build (cli)
  Scenario: the migrated harness runs
    Given a real project with an Effect harness that merges a service layer with a pinned-clock helper
    When the codemod runs and the migrated file is executed with the workspace packages
    Then `wire` over the harness map builds, the service answers and the clock entry reads the pinned time
    And before the fix the same run died with `wire: factories must be functions`

  Scenario: a second codemod run changes nothing (idempotent)

  Scenario: the clock entry is left in the report (exceptional)
    Given the migrated file
    Then it still holds `clock: () => fixedClock(NOW_MS)` and no `...fixedClock(`
```
