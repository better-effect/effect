# core/shield

Package `@better-effect/core`, unit `shield`: let an op finish although the caller is aborted, then end the caller aborted.

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/shield
  As a developer with a step that must not be cut in half (a commit, a release, a flush)
  I want to run it to completion even when the caller aborts
  so that the step finishes cleanly and the caller still ends as aborted afterwards.

  # Local fixtures
  #   gate = a deferred the spec opens by hand; critical = an op that logs 'critical start',
  #   awaits the gate, then logs 'critical end' and returns 'done'
  #   after = an abort-aware step: a later `use(sleep-like op)` or `await sleep(0)` in the caller body
  #   controller = AbortController whose signal is passed to the run
  #   Cross-unit rows: resource/scope shielding is owned by the resource unit (B-Effect-coreconc01-09),
  #   `s.spawn(shield(child))` by the scope unit (B-Effect-coreconc01-65), `timeout(shield(src))` by the timeout unit.

  # ------------------------------------------------------------------ valid: transparent without abort

  @B-Effect-coreconc01-55 @D-38
  Scenario Outline: with no abort a shielded op behaves like the op itself
    Given an op that <source>
    When `shield(source)` is run without any abort
    Then the settled outcome is <outcome>
    And the same value, failure object or defect instance as the plain op gives

    Examples:
      | source                  | outcome                     |
      | returns 7               | { kind: 'ok', value: 7 }    |
      | fails with 'bad'        | { kind: 'failure', error: 'bad' } |
      | throws the Error X      | { kind: 'defect', defect: X } |

  @B-Effect-coreconc01-55 @D-38
  Scenario: inside the shield the signal never aborts
    Given an op that records `signal.aborted` before and after awaiting the gate
    And `shield(op)` run with a controller that is aborted with 123 while the op waits at the gate
    When the gate opens and the run is settled
    Then the op recorded `false` at both points
    And the signal seen inside is not the caller's signal object

  @B-Effect-coreconc01-55 @D-38
  Scenario: deps and clock pass through the shield
    Given an op that returns `deps.tag` and `now()` and a manual clock at 500
    When `shield(op)` is run with deps `{ tag: 'T' }` and that clock
    Then the result is `ok` with 'T' and 500

  # ------------------------------------------------------------------ abort while running

  @B-Effect-coreconc02-12 @D-38 @upstream:Fiber.test.ts:325
  Scenario: the shielded op runs to completion, the caller then ends aborted with the reason
    Given an outer body that runs `shield(critical)` with `use` and then an abort-aware step (`sleep(10)`), logging 'aborted' in a `catch` of the abort
    And a run started with a controller
    When `critical` has logged 'critical start', the spec logs 'abort requested' and calls `controller.abort(123)`
    Then the run is still pending right after the abort
    When the gate opens and `critical` logs 'critical end'
    Then the run settles `{ kind: 'aborted', reason: 123 }`
    And the event order is ['critical start', 'abort requested', 'critical end', 'aborted']

  @B-Effect-coreconc02-12 @D-38 @upstream:Fiber.test.ts:325
  Scenario: the step after the shield never runs
    Given the same outer body with a step `log.push('after shield')` placed after an abort-aware await following the shield
    When the abort happens while `critical` runs and the gate then opens
    Then 'after shield' is never logged
    And the run settles aborted with reason 123

  @B-Effect-coreconc02-12 @B-Effect-coreconc01-55 @D-38
  Scenario: the shielded value is dropped
    Given `shield(critical)` as the whole op (nothing after it)
    And a controller aborted with 123 while `critical` waits
    When the gate opens
    Then the run resolves `{ kind: 'aborted', reason: 123 }` and does not produce `{ kind: 'ok', value: 'done' }`
    And `critical`'s side effects ('critical end') did happen

  @B-Effect-coreconc01-55 @D-38 @Q-B-coreconc01-06 @upstream:Effect.test.ts:2586
  Scenario: a typed failure of the shielded op is dropped as well
    Given a shielded op that waits at the gate and then fails with 'bad'
    And a controller aborted with 123 while it waits
    When the gate opens and the run is settled
    Then the outcome is `{ kind: 'aborted', reason: 123 }`, not a failure

  @B-Effect-coreconc01-55 @D-38 @upstream:Effect.test.ts:2606
  Scenario: recovery placed outside the shield does not run
    Given `orElse(shield(failingAfterGate), spy)` where `failingAfterGate` waits at the gate and fails with 'bad'
    And a controller aborted with 123 while it waits
    When the gate opens and the run is settled
    Then the spy was never called and the outcome is aborted with 123
    And the same holds for `recover` over a tagged failure

  @B-Effect-coreconc01-55 @D-38 @upstream:Effect.test.ts:2586
  Scenario: recovery inside the shield still runs while the abort is pending
    Given `shield(orElse(failingAfterGate, (e) => { log.push('recovered ' + e); return 'ok-value' }))`
    And a controller aborted with 123 while the inner op waits at the gate
    When the gate opens and the run is settled
    Then the log contains 'recovered bad' once
    And the outcome is still `{ kind: 'aborted', reason: 123 }` (the recovered value is dropped)

  @B-Effect-coreconc01-55 @D-38
  Scenario: later steps inside the shield run, including awaiting the clock
    Given a shielded op that logs 'one', sleeps 50 ms on a manual clock, logs 'two'
    And a controller aborted with 'halt' right after 'one'
    When the clock advances by 50 ms
    Then the log is ['one', 'two'] and the run settles aborted with 'halt'

  @B-Effect-coreconc01-55 @D-38
  Scenario: BP-06 no time bound in 1.0
    Given a shielded op waiting at the gate and a controller aborted with 123
    When 10 minutes pass on the manual clock without the gate opening
    Then the run is still pending (the shield imposes no deadline)

  # ------------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-55 @D-04 @D-38 @upstream:Effect.test.ts:2628
  Scenario: a defect inside the shield wins over the abort
    Given a shielded op that waits at the gate and then throws the error X
    And a controller aborted with 123 while it waits
    When the gate opens and the run is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical instance
    And `errors` is [123]

  @B-Effect-coreconc01-55 @D-38
  Scenario: a throwing cleanup inside the shield is a defect even without a pending abort
    Given a shielded op whose `finally` throws C after returning 'v'
    When it is settled without abort
    Then the outcome is `{ kind: 'defect', defect: C }`

  @B-Effect-coreconc01-55 @D-38
  Scenario: the caller is already aborted on entry
    Given a controller aborted with 'early' before the run starts
    When `shield(critical)` is run with its signal and settled
    Then `critical` was never invoked (the log is empty)
    And the outcome is `{ kind: 'aborted', reason: 'early' }`

  @B-Effect-coreconc02-12 @D-38
  Scenario: abort after the shielded op finished is handled by the next abort-aware step, not by the shield
    Given `shield(critical)` finishes and logs 'critical end' before the abort happens
    And the body then runs an abort-aware step
    When the controller is aborted with 123 after the shield
    Then the shielded value was returned to the body normally
    And the next abort-aware step ends the run aborted with 123

  @B-Effect-coreconc01-55 @core-A6 @D-38
  Scenario: no listener is left on the caller signal afterwards
    Given a caller signal with a spy on `addEventListener` and `removeEventListener`
    When `shield(critical)` is run to its end without abort, and again with an abort during the run
    Then in both runs every listener added for 'abort' was removed again
    And no listener-count warning was emitted over 1 000 sequential runs under one long-lived signal

  @B-Effect-coreconc02-12 @D-38
  Scenario: shield is reusable and building it runs nothing
    Given `const s = shield(critical)` built
    Then 'critical start' was not logged
    When `s` is run twice, once aborted during the run and once undisturbed
    Then the first ends aborted and the second ends `{ kind: 'ok', value: 'done' }`, each logging its own start and end once
```
