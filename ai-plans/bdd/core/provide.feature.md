# core/provide

Package `@better-effect/core`, unit `provide`: supply some deps to an op for exactly as long as it runs; the nearest provider wins.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/provide
  As a developer wiring ops
  I want to hand some dependencies to one op without touching its callers
  so that the override is visible only inside that op and the caller's deps are never changed.

  # Local fixtures
  #   readDeps = op<{ deps: { tag: string } }>()(async ({ deps }) => deps.tag)
  #   Deps objects are plain objects; specs keep a reference and compare identity and keys afterwards.
  #   "manual clock" is the local test clock (settable `now`).

  # ------------------------------------------------------------------ valid

  @B-Effect-coreconc01-10 @upstream:Effect.test.ts:471
  Scenario: a provided dep is visible inside the op
    Given an op that returns `deps.tag` and requires `{ tag: string }`
    When `provide(source, { tag: 'A' })` is run with no deps at all
    Then the result is `{ kind: 'ok', value: 'A' }`
    And the type of the provided op requires no deps (the spec calls `run` without a deps argument)

  @B-Context-coreother02-01 @B-Context-coreother02-02 @D-36 @Q-B-coreother02-01
  Scenario: the inner op sees the caller's deps plus the provided ones
    Given an op that returns `{ ...deps }` and requires `{ a: number; b: number }`
    When `provide(source, { b: 2 })` is run with deps `{ a: 1 }`
    Then the inner op saw an object whose keys are `a` and `b` with values 1 and 2

  @B-Context-coreother02-02 @D-36 @Q-B-coreother02-01 @upstream:Context.test.ts:317
  Scenario: on a shared key the provided value wins, every other key from both sides is kept
    Given an op returning a copy of its deps
    When `provide(source, { b: 'inner', c: 'only-inner' })` is run with deps `{ a: 'outer', b: 'outer' }`
    Then the inner op saw `{ a: 'outer', b: 'inner', c: 'only-inner' }`

  @B-Context-coreother02-02 @upstream:Context.test.ts:327
  Scenario: providing an empty object is transparent
    Given an op returning its deps object
    When `provide(source, {})` is run with deps D
    Then the inner op saw an object with exactly the keys and values of D
    And the result of an op that returns 1 is `ok(1)` whether or not it is wrapped

  @B-Context-coreother02-01 @upstream:Context.test.ts:25 @upstream:Context.test.ts:31
  Scenario: a key given again keeps working and leaving a key out is expressed in plain code
    Given deps `{ a: 1, b: 2 }`
    When `provide(source, { b: 20 })` is run
    Then the inner op saw `b === 20` and `a === 1`
    And when the caller instead derives `const { b, ...rest } = deps` and runs `source` with `rest`, the inner op sees no key `b`
    And in both cases the original deps object still holds `{ a: 1, b: 2 }`

  @B-Context-coreother02-02 @D-36 @Q-U-P02-32
  Scenario: extra keys in the provided object or in the caller's deps are accepted
    Given an op requiring `{ tag: string }`
    When `provide(source, { tag: 'A', unrelated: 99 })` is run with deps `{ other: true }`
    Then the result is `{ kind: 'ok', value: 'A' }`
    And the inner deps object also holds `unrelated` and `other` unchanged

  @B-Effect-coreconc01-10 @D-36
  Scenario: nested providers, the one nearest to the op wins
    Given an op returning `deps.tag`
    When `provide(provide(source, { tag: 'inner' }), { tag: 'outer' })` is run
    Then the result is `{ kind: 'ok', value: 'inner' }`
    And `provide(provide(source, { tag: 'a' }), { tag: 'b', extra: 1 })` still reports 'a' for `tag`

  @B-Effect-coreconc01-10 @D-36
  Scenario: an outer provider supplies what the inner one leaves out
    Given an op requiring `{ tag: string; n: number }` and returning both
    When `provide(provide(source, { tag: 'T' }), { n: 5 })` is run with no deps
    Then the result is `{ kind: 'ok', value: { tag: 'T', n: 5 } }`

  # ------------------------------------------------------------------ scoping

  @B-Effect-coreconc01-95 @upstream:Effect.test.ts:5628
  Scenario: the override lasts only while the inner op runs (required dep)
    Given `inner` returns `deps.n` and requires `{ n: number }`
    And an outer op with required dep `n` whose body reads `deps.n`, then runs `provide(inner, { n: deps.n + 1 })` with `use`, then reads `deps.n` again
    When it is run with deps `{ n: 1 }`
    Then the three readings are [1, 2, 1]

  @B-Effect-coreconc01-95 @upstream:Effect.test.ts:5642
  Scenario: the same holds for a dep with a default
    Given an outer op whose body reads `deps.n ?? 1`, runs `provide(inner, { n: (deps.n ?? 1) + 1 })` and reads `deps.n ?? 1` again
    When it is run with deps `{}` and again with deps `{ n: 10 }`
    Then the readings are [1, 2, 1] and [10, 11, 10]

  @B-Effect-coreconc01-10 @B-Effect-coreconc01-95
  Scenario: the override reaches ops started below the provided op
    Given `provide(parent, { tag: 'X' })` where `parent` uses a child op that reads `deps.tag` with `use`
    When it is run
    Then the child saw 'X'

  @B-Effect-coreconc01-10 @D-36
  Scenario: signal and clock of the caller are passed on unchanged
    Given a signal S and a manual clock set to 5000
    And an inner op that returns its `signal` and `now()`
    When `provide(source, { tag: 'A' })` is run with that context
    Then the inner op saw the same signal object S and `now() === 5000`

  @B-DateTime-coreother02-03 @upstream:DateTime.test.ts:35 @upstream:DateTime.test.ts:45
  Scenario Outline: a time zone supplied through provide formats the fake instant
    Given an op that formats `now()` with `new Intl.DateTimeFormat('en-CA', { timeZone: deps.timeZone, dateStyle: 'short', timeStyle: 'long', hourCycle: 'h23' })` and returns the text parts (date, hour, offset name)
    And a manual clock set to <instant>
    When `provide(source, { timeZone: 'Pacific/Auckland' })` is run
    Then the formatted local date is <date> and the local hour is <hour>
    And running it with timeZone 'UTC' under the same clock gives the UTC wall time instead

    Examples:
      | instant (epoch ms)    | date       | hour |
      | 0                     | 1970-01-01 | 12   |
      | 2023-12-31T11:00:00Z  | 2024-01-01 | 00   |

  @B-DateTime-coreother02-03 @upstream:DateTime.test.ts:83 @upstream:DateTime.test.ts:187
  Scenario: the zone is only an ordinary dep, so the offset of the zone follows the instant
    Given the same formatting op
    When it is run under the instants 2023-12-31T11:00:00Z (summer time in Auckland) and 2024-07-01T00:00:00Z (winter time)
    Then the reported offsets are +13 and +12 respectively

  @B-DateTime-coreother02-03 @upstream:DateTime.test.ts:453 @upstream:DateTime.test.ts:463
  Scenario: the formatted value is the same however the zone dep is given
    Given deps `{ timeZone: 'Pacific/Auckland' }` given once by `provide` and once directly in the call to `run`
    When the formatting op is run both ways under the same manual clock
    Then both results are equal

  # ------------------------------------------------------------------ invalid / immutability

  @B-Context-coreother02-01 @upstream:Context.test.ts:17
  Scenario: the caller's deps object is never mutated
    Given a caller deps object D with keys `a`, `b` in that order, frozen with `Object.freeze` for the check
    When `provide(source, { b: 'new', c: 'added' })` is run with D
    Then no TypeError occurred
    And D is the same object, still has exactly keys `a`, `b` in that order and the original values
    And the inner deps object is a different object from D

  @B-Context-coreother02-01
  Scenario: the provided object is not mutated either
    Given a provided object P `{ tag: 'A' }` frozen with `Object.freeze`
    When `provide(source, P)` is run with deps `{ other: 1 }`
    Then P still has exactly the key `tag` with value 'A'
    And the same P can be used for a second run with different caller deps and gives the same inner `tag`

  @B-Effect-coreconc01-04 @upstream:Effect.test.ts:197
  Scenario: aborted before the inner op starts, the original deps are still seen afterwards
    Given an outer op with deps `{ value: 1 }` whose body awaits a gate, then runs `provide(inner, { value: 2 })` with `use`, and has a `finally` that records `deps.value`
    And a controller aborted while the body waits at the gate (the gate then opens)
    When the run is settled
    Then the outcome is aborted with the controller's reason
    And `inner` never started
    And the `finally` recorded 1
    And the original deps object still holds `{ value: 1 }`

  @B-Effect-coreconc01-04
  Scenario: a call made while the signal is already aborted never invokes the inner op
    Given a controller aborted with reason 'early' before the run
    When `provide(source, { value: 2 })` is called with that signal and settled
    Then the outcome is `{ kind: 'aborted', reason: 'early' }`
    And the inner op body was never invoked and the deps object given to the call is unchanged

  # ------------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-10 @D-61
  Scenario: a defect of the inner op passes through
    Given an inner op that throws the error X
    When `provide(source, { tag: 'A' })` is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical instance

  @B-Effect-coreconc01-10
  Scenario: a typed failure of the inner op passes through unchanged
    Given an inner op that fails with the string 'bad'
    When `provide(source, { tag: 'A' })` is run
    Then the result is `{ kind: 'failure', error: 'bad' }`

  @B-Effect-coreconc01-95
  Scenario: building a provided op runs nothing and each run starts from the caller's deps
    Given a spy inner op
    When `provide(source, { n: 2 })` is built
    Then the spy was not called
    When it is run twice with deps `{ n: 1 }` and then `{ n: 100 }`
    Then the spy ran twice, saw `n === 2` both times, and each run's caller deps stayed as given
```
