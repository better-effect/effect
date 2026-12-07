Feature: core/run
  As an application author
  I want one runner, run, that always resolves with what happened
  So that the edge of a program switches on a plain outcome and never needs try/catch

  Phase 3 rewrite (T-606). Replaces the phase 2 pair run / runOrThrow. Governing rules: DL-27 (never throws; one runner), DV-01, DV-02, DV-03, DV-04, CC-01, G2 section 3.2 interface 1 and RT-01 (presented, not yet confirmed by the user), QS-19, QS-29, CF-01, CF-02, CF-04; D-36 / Q-U-P02-11 (run(op) without deps kept); V-31 (the name RunContext is kept).
  The defect kind carries its object in the field `defect` (DL-62 closes CF-04 on the core.d.ts spelling); the lost endings are the field `errors` (DL-46); `Result` is the only result type (DL-62). A body that ignores an abort and then returns keeps its value (Q-RP-09).
  Shapes: run resolves exactly one of
    { kind: 'ok', value }
    { kind: 'failure', error }
    { kind: 'defect', defect }
    { kind: 'aborted', reason }
  and a failure, defect or aborted outcome carries an optional `errors` array that is absent when nothing was lost.
  The internal op call protocol (calling an op directly gives Promise<Result>, with defects and aborts as rejections) is not the public edge; it is described in the op feature.
  Fixtures: class NotFound extends NamedError('NotFound')<{ message: string; id: string }> {}.
  Helpers (RED-SPEC): a gate (a promise plus open and reject handles), a manual clock, a counting AbortSignal listener probe, an unhandled-rejection probe collecting process-level "unhandledRejection" events. Every scenario that has a body ignoring its signal opens its gate before the end, so no spec can hang.
  Ledger statements for B-Effect-coreconc01-06, B-Effect-coreconc01-58 and B-Result-coreother04-04 are pre-propagation (they name runOrThrow, OpFailure and "waits forever"): the scenarios below state the phase 3 behaviour with the same row ids.

  # ---------------------------------------------------------------- ok, failure, defect

  @B-Effect-coreconc01-06 @DL-27 @phase3 @upstream:Effect.test.ts:383
  Scenario: run resolves the value as an ok outcome
    # ledger pre-propagation: the row says `await runOrThrow(op, deps)` resolves to 1
    Given an op whose body returns 1
    When I await run(op, {})
    Then the result is { kind: 'ok', value: 1 }
    And the result has no key named "error" and no key named "errors"

  @B-Effect-coreconc01-06 @D-36 @DL-27 @phase3
  Scenario: run drives the op call and reshapes its result
    Given an op needing deps { n: number } that returns deps.n * 2
    When I call run(op, { n: 4 }, ctx) and, separately, op({ n: 4 }, ctx) with the same ctx
    Then run resolves { kind: 'ok', value: 8 }
    And the direct call resolves the internal result { kind: 'ok', value: 8 }
    And the context seen by the body is the same object in both calls

  @B-Effect-coreconc01-06 @D-36 @Q-U-P02-11 @DL-27 @phase3
  Scenario: run without deps when none are required
    Given an op built by op()(async () => "x")
    When I call run(op)
    Then it resolves { kind: 'ok', value: "x" }
    And the body saw an empty deps object (no property keys)

  @B-Effect-coreconc01-06 @DL-27 @phase3
  Scenario: extra keys in deps are accepted
    Given an op typed with deps { a: number } that returns deps.a
    When I call run(op, { a: 1, b: "extra" })
    Then it resolves { kind: 'ok', value: 1 }
    And the body can still read deps.b through a cast

  @B-Effect-coreconc01-06 @D-36 @DL-27 @phase3
  Scenario: a hand-written function is run like any op
    Given the function (deps, ctx) => Promise.resolve(ok(deps.v + 1))
    When I call run(fn, { v: 1 })
    Then it resolves { kind: 'ok', value: 2 }

  @B-Effect-coreconc01-06 @D-36 @DL-27 @DV-01 @phase3
  Scenario: a typed failure resolves as a failure outcome with the very error object
    Given an op returning fail(f) with f = new NotFound({ message: "nope", id: "1" })
    When I call run(op)
    Then it resolves { kind: 'failure', error: f } and error is f (Object.is)
    And the promise did not reject

  @B-Effect-coreconc01-06 @DL-27 @phase3
  Scenario Outline: any value can be the failure
    Given an op returning fail(<failure>)
    When I call run(op)
    Then it resolves { kind: 'failure', error: <failure> } with exactly that value

    Examples:
      | failure              |
      | "text"               |
      | 0                    |
      | undefined            |
      | { code: 1 }          |

  @B-Result-coreother04-04 @DL-27 @CF-02 @phase3 @upstream:Result.test.ts:178
  Scenario: a typed failure is never wrapped, there is no OpFailure
    Given an op failing with f = new NotFound({ message: "no such user", id: "7" })
    When I await run(op) and look at the outcome
    Then the outcome is { kind: 'failure', error: f } and outcome.error is f (Object.is)
    And outcome.error.name is "NotFound" and its message is "no such user"
    And nothing was thrown
    # the message format "NotFound: no such user" (core-A4) moves to the expectOk assertion of the test package (T-715)

  @B-Result-coreother04-04 @DL-27 @CF-02 @phase3 @upstream:Result.test.ts:186
  Scenario: a Result unwrapped by hand throws whatever the caller throws
    Given r = err(f) with f = new NotFound({ message: "x", id: "1" })
    And a body that does "if (r.kind !== 'ok') throw r.error"
    When I await run(op)
    Then it resolves { kind: 'defect', defect: f } with the identical object
    # the failing branch of a Result is turned into a typed failure with fail(r.error), not by throwing

  @B-Result-coreother04-04 @DL-27 @D-01 @phase3
  Scenario: settle at the edge reports the same four kinds as run
    Given an op ending in the typed failure f
    When I await run(settle(op))
    Then it resolves { kind: 'ok', value: { kind: 'failure', error: f } }
    And no exception and no wrapper object was involved

  @B-Result-coreother04-04 @DL-27 @phase3 @cross-check
  Scenario: a validation failure of another unit surfaces as the error of the failure outcome
    # owned by the outcome unit (B-SchemaParser-schema05-04), restated only to fix the contract of run
    Given an op that fails with a parse-error-like NamedError failure p
    When I await run(op)
    Then it resolves { kind: 'failure', error: p } with p identical

  @B-Effect-coreconc01-06 @DV-03 @DL-27 @CC-01 @phase3
  Scenario: a thrown Error resolves as a defect with the same object and its original stack
    Given an op whose body throws e = new Error("boom") from a function named explodeHere
    When I await run(op)
    Then it resolves { kind: 'defect', defect: e } and defect is e (Object.is)
    And error.stack still contains "explodeHere"
    And the outcome is not a wrapper of any kind

  @B-Effect-coreconc01-06 @DV-03 @DL-27 @phase3
  Scenario Outline: a thrown value that is not an Error is kept as it is
    Given an op whose body throws <thrown>
    When I await run(op)
    Then it resolves { kind: 'defect', defect: <thrown> } with exactly that value (Object.is)

    Examples:
      | thrown                     |
      | the object { message: "boom" } |
      | the string "late"          |
      | undefined                  |
      | null                       |
      | 0                          |
      | a frozen plain object      |

  @B-Effect-coreconc01-06 @DL-27 @DV-01 @phase3
  Scenario: a hand-written op that throws synchronously still resolves a defect
    Given the function () => { throw new Error("sync") } used as an op
    When I call run(fn) without awaiting
    Then the call returns a Promise and does not throw
    And awaiting it resolves { kind: 'defect', defect } with that very Error

  @B-Effect-coreconc01-06 @DL-27 @DV-01 @phase3
  Scenario: a hand-written op that returns a rejected promise resolves a defect
    Given the function () => Promise.reject(d) with d = { code: "rejected" }
    When I await run(fn)
    Then it resolves { kind: 'defect', defect: d } with the identical object

  @new @DL-27 @DV-01 @QS-29 @phase3
  Scenario Outline: the promise of run never rejects, whatever the ending
    Given an op that ends <ending>
    When I call run(op) and attach both a fulfilment and a rejection handler
    Then only the fulfilment handler is called
    And its value has kind "<kind>"
    And the unhandled-rejection probe collected nothing

    Examples:
      | ending                               | kind    |
      | with the value 1                     | ok      |
      | with fail("e")                       | failure |
      | by throwing new Error("d")           | defect  |
      | because the caller aborted with "a"  | aborted |

  # ---------------------------------------------------------------- abort

  @B-Effect-coreconc02-13 @DL-27 @phase3 @upstream:Fiber.test.ts:401
  Scenario: an already aborted signal never starts the body
    Given a controller aborted with reason R before the call and a body spy
    When I call run(op, {}, { signal })
    Then it resolves { kind: 'aborted', reason: R } with reason identical to R
    And the spy was never called

  @B-Effect-coreconc02-13 @DL-27 @phase3
  Scenario: an already aborted signal without an explicit reason gives the platform AbortError
    Given controller.abort() with no argument
    When I call run(op, {}, { signal })
    Then it resolves { kind: 'aborted', reason } and reason is signal.reason, a DOMException named "AbortError"

  @B-Effect-coreconc02-13 @DL-27 @phase3
  Scenario: settle sees the same early abort as aborted
    Given the aborted signal and settle(op)
    When I run settle(op) with that context
    Then the value is { kind: 'aborted', reason: R } and the body was never called
    # the spawn half of this row (a child aborted before its first turn, parent settles ok) lives in the scope unit

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @phase3 @upstream:Effect.test.ts:2670
  Scenario: aborting while the body waits in an abort-aware step resolves aborted with the same reason object
    # ledger pre-propagation: the row says "waits forever"; the phase 3 reading is an abort-aware wait (use of a sub-op that waits on its signal)
    Given an op whose body awaits use(waiter) where waiter waits until its own signal aborts, and the run's signal is tied to a controller
    When the run has started and I call controller.abort(reason) with reason = new Error("stop")
    Then the run resolves { kind: 'aborted', reason } with reason identical to the given Error
    And settle of the same op gives { kind: 'aborted', reason } as well

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @phase3
  Scenario: aborting while sleeping on the clock resolves aborted and leaves no timer
    Given a body that awaits sleep(60_000) on a manual clock and the run's controller
    When controller.abort("stop") is called and no clock time passes
    Then the run resolves { kind: 'aborted', reason: "stop" }
    And the manual clock has no pending timers afterwards

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @Q-RP-09 @phase3
  Scenario: a body that ignores the abort keeps the run pending until the body settles
    Given a gate and a body that awaits the gate without looking at its signal and then returns "late"
    And a controller on the run
    When the run has started and the controller aborts with "stop"
    Then after ten event-loop turns the run's promise is still pending
    When the test opens the gate
    Then the run resolves { kind: 'ok', value: "late" }
    # the body kept its value because it never noticed the abort (Q-RP-09); the bound on such a wait is scope abandonAfter, not run

  @B-Effect-coreconc01-58 @DL-17 @DV-06 @CC-02 @phase3
  Scenario: a body that ignores the abort and then fails ends as a defect, the abort reason is kept as lost
    Given a gate and a body that awaits the gate without looking at its signal and then throws d = new Error("late failure")
    And a controller on the run
    When the controller aborts with "stop" and then the test rejects the gate with d
    Then the run resolves { kind: 'defect', defect: d }
    And errors contains "stop"

  @B-Effect-coreconc01-58 @DL-27 @phase3
  Scenario: the signal given to run is handed to the body unchanged
    Given a body returning its signal
    When I run it with ctx = { signal }
    Then the value is the same signal object (Object.is)

  @B-Effect-coreconc01-58 @S-core-09 @phase3
  Scenario: finishing a run removes the listeners it added
    Given a long-lived signal with a listener counter and an op that sleeps briefly on a manual clock
    When the run ends with an ok outcome
    Then the counter shows zero listeners
    And the same holds after a run that ends failure, defect and aborted

  @B-scope-misc02-02 @DL-15 @DL-27 @phase3
  Scenario: a cleanup that throws while the run is being aborted resolves a defect with that error
    Given a body that holds "await using" a resource whose dispose throws c = new Error("cleanup-broke")
    And the body waits on its signal inside that block
    When the controller aborts with "halt"
    Then the run resolves { kind: 'defect', defect: c }
    And errors contains "halt"
    And a test that awaits the run sees the defect without any extra listener on the process

  # ---------------------------------------------------------------- precedence and errors

  @new @QS-19 @DL-15 @DV-04 @CC-01 @phase3
  Scenario: defect beats failure beats abort, the others are kept in errors
    Given all of three children on a manual clock: child A fails with "f" at 10 ms, child B throws d = new Error("bug") at 20 ms, child C waits on its signal
    And a controller on the run that aborts with "halt" at 5 ms
    When the clock advances by 20 ms
    Then the run resolves { kind: 'defect', defect: d }
    And errors holds exactly the two values "f" and "halt" (compared as a set)
    And the same op without the throwing child resolves { kind: 'failure', error: "f" } with errors holding "halt"
    And the same op with only the abort resolves { kind: 'aborted', reason: "halt" } with no errors key

  @new @DV-02 @DL-27 @phase3
  Scenario: the outcome is flat, there is no cause tree
    Given an op that fails with "e" while its cleanup also throws c = new Error("c")
    When I await run(op)
    Then the outcome keys are exactly "kind", "defect" and "errors"
    And outcome.defect is c and outcome.errors is a plain array holding "e"
    And the outcome has no key named "cause" and no nested outcome object

  # ---------------------------------------------------------------- removed names

  @B-Result-coreother04-04 @DL-27 @CF-02 @phase3
  Scenario: the run module exports run only
    When the module namespace of the run source file is read
    Then Object.keys of it is ["run"]
    And neither runOrThrow nor OpFailure nor TYPED_FAILURE_MESSAGE is a key

  # ---------------------------------------------------------------- types

  @new @DL-27 @QS-29 @phase3
  Scenario: run without deps for an op that needs deps is a type error
    Given an op typed with deps { db: Db }
    Then run(op) is a compile error
    And run(op, {}) is a compile error because "db" is missing
    And run(op, { db }) compiles and has the type Promise of Result of the op's value and failures

  @new @D-36 @Q-U-P02-11 @phase3
  Scenario: run without deps compiles when the empty object satisfies the deps type
    Given an op typed with deps {} and an op typed with the optional deps { log?: Logger }
    Then run(op) compiles for both
    And run(op, {}) compiles for both

  @new @DL-27 @phase3
  Scenario: a value that is not an op cannot be run
    Then run(42) and run("x") and run(undefined) are compile errors
