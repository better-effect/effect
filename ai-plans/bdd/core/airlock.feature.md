# core/airlock

Source: T-614 (phase 3 re-plan, wave P3-A). Replaces the removed unit core/from-promise (its feature file is deleted; its rows B-Effect-coreconc01-12, -13, -61 and B-Config-coreother01-19 move here, their statements name `fromPromise` and are pre-propagation, DL-29).
Contract (proposal Q-RP-01, no phase 2 or 3 file declares the signature): `airlock({ classify })` returns an airlock, `Airlock<E>`, which is a function `(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>`. `classify(thrown: unknown): E` is required and is called once per failure. The airlock itself runs nothing when created or applied; the returned op runs the call each time it is run.
Governing rules: DL-16, DL-29, CC-17 (module shape, call site, explicit exported union), G2 4.2 and 5.2 "airlock", RT-05, DV-14, QS-29, CF-03, DV-06 / CC-02 (cooperative abort).
Deferred to wave B (T-652 to T-654): `transient: [...]` and the default retry. This unit has no `transient` option and no retry; a failed call is classified once.
Flags: Q-RP-07 (after an abort the airlock waits for the call to settle, then ends `aborted`; Effect abandons the promise instead, so the old row B-Effect-coreconc01-61 "settles at once without waiting" is inverted); DV-14 transient default is a user-owned open item, not decided here.
Test support assumed (RED-SPEC): `deferred()` (a promise plus resolve and reject handles), `gate()`, a counting AbortController subclass, an abort-listener counter around a signal, an unhandled-rejection probe collecting process-level "unhandledRejection" events. Every call that ignores its signal is released by a deferred or gate that the scenario resolves or rejects itself before it ends, so no spec can hang.
Fixtures: class PgError union members `class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}` and `class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}`; `type PgError = ConnectionLost | QueryFailed`; `classify = (thrown) => new QueryFailed({ cause: thrown })` unless a scenario says otherwise.

```gherkin
@core @airlock
Feature: core/airlock
  As an author who calls a library that throws untyped errors and may ignore cancellation
  I want one small wrapper that classifies every failure once and passes the run's signal into the call
  so that the op's error type names real errors and the call stops when the run is aborted.

  # ------------------------------------------------------------ valid: the three endings of a call

  @B-Effect-coreconc01-12 @DL-29 @CC-17 @phase3 @upstream:Effect.test.ts:626
  Scenario: a resolved call ends ok with the value and classify is not called
    Given pg = airlock({ classify }) with a classify spy and call = () => Promise.resolve(5)
    When I run pg(call)
    Then the outcome is { kind: 'ok', value: 5 }
    And the classify spy was not called

  @B-Effect-coreconc01-12 @DL-29 @phase3 @upstream:Effect.test.ts:632
  Scenario Outline: the call may return a plain value or a thenable
    Given call returns <returned>
    When I run pg(call)
    Then the outcome is { kind: 'ok', value: <value> }
    And the classify spy was not called

    Examples:
      | returned                                                | value     |
      | the number 7                                            | 7         |
      | the undefined value                                     | undefined |
      | a hand-made object with only a then method resolving 8 | 8         |

  @B-Effect-coreconc01-12 @DL-29 @CC-17 @phase3 @upstream:Effect.test.ts:665
  Scenario: a rejection goes through classify and the op fails with exactly what classify returned
    Given call = () => Promise.reject(c) with c = new Error("connection reset")
    And classify returns the object q = new QueryFailed({ cause }) built from its argument
    When I run pg(call)
    Then the outcome is { kind: 'failure', error: q } with error identical to q
    And q.cause is c (Object.is)
    And the classify spy was called exactly once

  @B-Effect-coreconc01-12 @DL-29 @phase3 @upstream:Effect.test.ts:674
  Scenario: a synchronous throw inside the call is classified the same way
    Given call = () => { throw c } with c = new Error("sync")
    When I run pg(call)
    Then the outcome is { kind: 'failure', error } where error is a QueryFailed whose cause is c
    And running the op did not throw synchronously and its promise did not reject

  @B-Effect-coreconc01-12 @DL-29 @phase3
  Scenario Outline: any rejection value is handed to classify unchanged
    Given classify returns its argument unchanged and call rejects with <thrown>
    When I run pg(call)
    Then the outcome is { kind: 'failure', error: <thrown> } with exactly that value (Object.is)

    Examples:
      | thrown                             |
      | the string "text"                  |
      | undefined                          |
      | null                               |
      | 0                                  |
      | a NamedError error instance            |
      | a plain object { code: 1 }         |

  @B-Effect-coreconc01-12 @S-core-07 @DL-29 @phase3 @upstream:Effect.test.ts:681
  Scenario: the call and classify are each called with exactly one argument and no this
    Given call and classify declared as functions that record arguments.length and this
    When the op runs once with a resolving call and once with a rejecting call
    Then the call saw one argument (the signal) and this undefined in both runs
    And classify saw one argument (the thrown value) and this undefined

  @new @DL-29 @CC-17 @phase3
  Scenario: the failure of an airlocked call fails the enclosing op through use
    Given an op declaring errors { QueryFailed } whose body does "return await use(pg(() => Promise.reject(c)))"
    When I run that op
    Then the outcome is { kind: 'failure', error } where error is a QueryFailed whose cause is c
    And the statements after the use did not run

  # ------------------------------------------------------------ invalid and exceptional: classify itself

  @new @DL-29 @CC-01 @phase3 @upstream:Effect.test.ts:695
  Scenario: a classify that throws ends the op as a defect with the thrown value
    Given call rejects with c and classify throws the object m = { code: 1 }
    When I run pg(call)
    Then the outcome is { kind: 'defect', defect: m } with the same object
    And the promise of run did not reject

  @new @DL-29 @CC-01 @phase3
  Scenario: a classify that throws for a synchronous throw of the call is a defect too
    Given call = () => { throw c } and classify throws the Error k = new Error("classifier broke")
    When I run pg(call)
    Then the outcome is { kind: 'defect', defect: k } with the identical Error

  @new @DL-29 @phase3
  Scenario: building the op calls nothing
    Given call and classify spies
    When I create pg = airlock({ classify }) and build pg(call) and never run it
    Then neither spy was called

  @new @DL-29 @phase3
  Scenario: running the same op twice calls the call twice
    Given a call spy returning a resolved promise and op = pg(call)
    When I run op twice
    Then the call spy was called twice and both outcomes are ok

  # ------------------------------------------------------------ the run's own signal

  @B-Effect-coreconc01-13 @DL-29 @phase3 @upstream:Effect.test.ts:708
  Scenario: the call receives the run's own signal
    Given a controller and call = (signal) => Promise.resolve(signal)
    When I run pg(call) with ctx = { signal: controller.signal }
    Then the value is controller.signal (Object.is)

  @B-Effect-coreconc01-13 @DL-29 @phase3 @upstream:Effect.test.ts:719
  Scenario: no AbortController is allocated per call
    Given globalThis.AbortController replaced by a counting subclass
    When I run pg(call) three times with a given signal and once with no context
    Then the construction count is 0

  @B-Effect-coreconc01-13 @DL-29 @phase3 @upstream:Effect.test.ts:734
  Scenario: aborting the run flips the signal while the call is pending
    Given a call that returns a pending deferred promise and records the signal it got
    When the run has started and the controller aborts with reason R
    Then the recorded signal's aborted flag is true and its reason is R
    When the test resolves the deferred with 1
    Then the run resolves { kind: 'aborted', reason: R }

  # ------------------------------------------------------------ cooperative abort (Q-RP-07)

  @B-Effect-coreconc01-61 @Q-RP-07 @DV-06 @CC-02 @DL-17 @phase3 @upstream:Effect.test.ts:747
  Scenario: after an abort the airlock waits for the call to settle, then ends aborted with the reason
    # ledger pre-propagation: the row says it settles at once without waiting for the promise (inverted)
    Given a call returning a deferred promise that ignores the signal, and a classify spy
    And a controller on the run
    When the run has started and the controller aborts with reason R
    Then after ten event-loop turns the run's promise is still pending
    When the test resolves the deferred with 99
    Then the run resolves { kind: 'aborted', reason: R } with reason identical to R
    And the value 99 was dropped and the classify spy was not called

  @B-Effect-coreconc01-61 @Q-RP-07 @DV-06 @phase3
  Scenario: a call that honours the signal ends the op aborted as soon as it rejects with the reason
    Given a call that rejects with signal.reason when its signal aborts, and a classify spy
    When the run has started and the controller aborts with reason R
    Then the run resolves { kind: 'aborted', reason: R } without any further event
    And the classify spy was not called and no typed failure appeared

  @B-Effect-coreconc01-61 @Q-RP-07 @DV-06 @phase3
  Scenario: a late non-abort rejection after the abort is classified and wins over the abort
    Given a call returning a deferred promise that ignores the signal, and a classify spy
    And the run was aborted with reason R and is still waiting
    When the test rejects the deferred with new Error("late")
    Then the classify spy was called once with that error
    And the run resolves { kind: 'failure', error: <what classify returned>, errors: [R] } (DL-15 precedence)
    And the unhandled-rejection probe collected nothing during the test

  @B-Effect-coreconc01-61 @DL-29 @phase3
  Scenario: an already aborted signal never invokes the call
    Given a signal aborted with reason R and a call spy and a classify spy
    When I run pg(call) with that signal
    Then the run resolves { kind: 'aborted', reason: R }
    And the call spy and the classify spy were not called

  @B-Effect-coreconc01-61 @S-core-09 @phase3
  Scenario: the abort listener is removed after settlement
    Given a long-lived signal with a listener counter
    When the op resolves, and in another run rejects through classify
    Then the counter is back to 0 after each run

  @B-Effect-coreconc01-61 @S-core-09 @phase3
  Scenario: the abort listener is removed after an abort as well
    Given the same counted signal and a call that honours its signal
    When the run is aborted and has resolved aborted
    Then the counter is 0

  @B-Effect-coreconc01-61 @core-A7 @phase3
  Scenario: an abort that is observed before the airlock continues wins over a value already queued
    Given a call whose promise is already resolved with 1 and a controller aborted in the same tick before the airlock's continuation runs
    When the run is awaited
    Then the run resolves { kind: 'aborted', reason } with the signal's reason
    And it does not resolve { kind: 'ok', value: 1 }

  @B-Config-coreother01-19 @DL-29 @phase3 @upstream:Config.test.ts:120
  Scenario: a pending source read that is aborted ends aborted, not as a failure
    Given a source function read through an airlock whose classify would turn any failure into a ConfigError-like NamedError failure
    And the source stays pending until its signal aborts and then rejects with signal.reason, recording the signal it received
    When the run has started and its controller aborts with reason R
    Then the run resolves { kind: 'aborted', reason: R } and not a failure
    And classify was not called
    And the source received the same signal as the run (Object.is) and sees it aborted

  # ------------------------------------------------------------ the module shape (CC-17)

  @new @CC-17 @DL-16 @phase3
  Scenario: an airlock is reusable and classifies each call independently
    Given pg = airlock({ classify }) where classify returns ConnectionLost for a thrown string "reset" and QueryFailed for anything else
    When I run pg(() => Promise.reject("reset")) and pg(() => Promise.reject(new Error("syntax")))
    Then the first outcome is a failure whose error is a ConnectionLost
    And the second outcome is a failure whose error is a QueryFailed
    And the airlock itself held no state between the two runs

  @new @CC-17 @RT-05 @phase3
  Scenario: an inline airlock covers a one-off call (the migration target of Effect.tryPromise)
    Given airlock({ classify: (thrown) => new AwsCallFailed({ cause: thrown }) })((signal) => sdk.send(cmd, { abortSignal: signal })) with a fake sdk that records the options it got
    When the op runs with a controller's signal
    Then the fake sdk received { abortSignal } with the run's signal (Object.is)
    And a rejection of the fake sdk gives { kind: 'failure', error } with error an AwsCallFailed

  @new @CC-17 @phase3
  Scenario: a callback-style library is wrapped by a promise that wires the signal
    Given a call that returns new Promise((resolve, reject) => { const req = fakeHttp.request({ signal }, resolve); req.on("error", reject) })
    And a fake request that rejects with an AbortError-named Error when its signal aborts
    When the run is aborted with reason R
    Then the run resolves { kind: 'aborted', reason: R }
    And without an abort the fake's "error" event gives { kind: 'failure', error } through classify

  @new @CC-17 @phase3
  Scenario: the call may be synchronous code such as reading a file with a sync API
    Given call = () => JSON.parse('{"a":1}') and another call = () => JSON.parse("{")
    When I run pg(first) and pg(second)
    Then the first outcome is { kind: 'ok', value: { a: 1 } }
    And the second outcome is { kind: 'failure', error } where error is a QueryFailed whose cause is a SyntaxError

  # ------------------------------------------------------------ type level

  @new @CC-17 @Q-RP-01 @phase3
  Scenario: an explicit exported union is checked against classify by assignment
    Given type PgError = ConnectionLost | QueryFailed
    Then const pg: Airlock<PgError> = airlock({ classify: (thrown) => new QueryFailed({ cause: thrown }) }) compiles
    And the same with a classify returning "ConnectionLost | QueryFailed" compiles
    And a classify that returns an instance of a class outside PgError (for example new Unrelated()) makes the assignment a compile error
    And pg(call) has exactly the type Op<A, PgError, {}> for a call returning A

  @new @CC-17 @QG-03 @Q-RP-01 @phase3
  Scenario: classify is required and must be a function
    Then airlock() with no argument is a compile error
    And airlock({}) is a compile error
    And airlock({ classify: "x" }) is a compile error

  @new @CC-17 @QG-03 @phase3
  Scenario: the call must take at most the signal and return a value or a promise
    Then pg((signal) => Promise.resolve(1)) and pg(() => 1) compile
    And pg((signal, extra) => 1) with a required second parameter is a compile error
    And pg(42) is a compile error
```
