# core/resource

Source: T-145, rewritten by T-620 (phase 3, wave P3-A). Contract: docs/architecture/phase2/core.d.ts (`resource`, `Resource`, `ResourceOptions`, `DEFAULT_RELEASE_DEADLINE_MS`), core.md S-core-14, S-core-53, S-core-54, S-core-55.
Phase 3 notes (T-620): `run` never rejects (DL-27), so every Then line about a run uses the outcome forms { kind: 'ok', value }, { kind: 'failure', error }, { kind: 'defect', defect } (the field is `defect`, DL-62) and { kind: 'aborted', reason }; settle and run report the same four kinds. Release errors are kept the way the platform's SuppressedError keeps them, and they take part in the precedence defect > failure > abort (DL-15(4), DL-15(6), CC-05, DV-21). Flag CF-14: QS-17 says "the outcome stays the typed failure" and CC-05 says a release error "does not replace the outcome", while DL-15(6) and CC-01 put a defect above a typed failure; we keep the precedence (core-A14): a release error after a typed failure is a defect and the failure is errors. Flag D-39: release receives the value only. Flag V-26: the name DEFAULT_RELEASE_DEADLINE_MS is kept until the rename pass. Native-first note (DL-34): `await using` with a plain disposable or an AsyncDisposableStack is the native path; `resource` adds a typed acquire failure and a shielded acquire. Every release, acquire or body that has to ignore a signal is released by a gate or deferred that the scenario opens itself before it ends, so no spec can hang. Scenarios marked @phase3 changed or are new; the others keep their text.
Test support assumed (RED-SPEC): manual clock, `deferred()`, `gate()`, a `log` array, a `mkResource(label)` helper returning acquire and release functions that log "<label>:acquire" / "<label>:release" and hand out a fresh object `{ id: label }` as the value.
Notation: "using block" = the op body that does `await using r = await use(resource(acquire, release))` and then its own code.

```gherkin
@core @resource
Feature: core/resource
  As a developer holding a connection, handle or lease
  I want resource(acquire, release) to pair acquisition with a guaranteed release
  so that nothing leaks on success, failure, defect or abort.

  # ------------------------------------------------------------ valid

  @B-Effect-coreconc01-77 @upstream:Effect.test.ts:3519 @D-39
  Scenario: the using code's value is the result and release runs once afterwards
    Given acquire is an op returning ok { id: "db" } and release logs "release" and returns nothing
    And a using block that reads r.value.id and returns 42
    When the using block's op runs
    Then the result is { kind: 'ok', value: 42 }
    And the log is ["release"]

  @B-Effect-coreconc01-08 @upstream:Effect.test.ts:415 @D-39 @Q-U-P02-38
  Scenario: release gets exactly the acquired value and nothing else, also when the using code throws
    Given a recording release function that stores its arguments
    And the using block throws Error("use-broke")
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: that same Error instance }
    And release was called exactly once with one argument, identical (===) to the object acquire returned
    # re-base: the statement passed (value, outcome); under D-39 only the value is passed

  @B-Effect-coreconc01-60 @upstream:Effect.test.ts:2757 @D-39
  Scenario: aborted using code still releases the value 123 and the run ends aborted
    Given acquire returns ok 123 and a using block that waits on its signal
    And a controller whose signal runs the op
    When the controller aborts with "halt" while the using code waits
    Then release was called once with 123 and with exactly one argument
    And settle reports { kind: "aborted", reason: "halt" }
    # re-base: release is not told the outcome

  @B-Effect-coreconc01-77 @upstream:Effect.test.ts:3555 @D-39
  Scenario: a typed failure of the using code is kept and release still runs
    Given a using block that fails with the object E = { code: "E" }
    When settle(usingOp) runs
    Then the outcome is { kind: "failure", error: E } with error identical to E
    And release ran once

  @B-Effect-coreconc01-77 @B-Effect-coreconc01-08 @D-39
  Scenario Outline: release runs exactly once for every ending of the using code
    Given the using code ends by <ending>
    When settle(usingOp) runs
    Then release ran exactly once and the outcome is <expected>

    Examples:
      | ending                 | expected                               |
      | returning "v"          | { kind: "ok", value: "v" }             |
      | failing with "e"       | { kind: "failure", error: "e" }        |
      | throwing Error("d")    | { kind: "defect", error: that Error } |
      | being aborted with "a" | { kind: "aborted", reason: "a" }       |

  @B-Effect-coreconc01-77 @D-16 @D-39
  Scenario: the resource exposes .value and is an async disposable
    Given acquire returns ok { id: "db" }
    When the op is run and its body inspects r
    Then r.value is that object and typeof r[Symbol.asyncDispose] is "function"

  # ------------------------------------------------------------ invalid

  @B-Effect-coreconc01-77 @upstream:Effect.test.ts:3529 @D-39
  Scenario: acquire fails: the op fails with that error, using code and release never run
    Given acquire is an op that fails with "no-connection"
    And the using block logs "using"
    When settle(usingOp) runs
    Then the outcome is { kind: "failure", error: "no-connection" }
    And the log is empty (neither "using" nor "release")

  @B-Effect-coreconc01-77 @D-39
  Scenario: acquire that throws is a defect and release does not run
    Given acquire throws Error("open-failed")
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: that same Error instance }
    And release did not run

  @B-Effect-coreconc01-77 @upstream:Effect.test.ts:3542 @upstream:Effect.test.ts:3581 @D-04 @D-39
  Scenario: only release throws: the ending is a defect with that error
    Given the using code returns 1 and release throws Error("close-failed")
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: that same Error instance }
    And no errors list is present

  @B-Effect-coreconc01-77 @upstream:Effect.test.ts:3591 @D-39
  Scenario: release that rejects asynchronously is a defect, same as a throw
    Given release returns a promise that rejects with Error("late-close")
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: that same Error instance }

  @B-Effect-coreconc01-77 @D-39 @D-21 @DL-27 @phase3
  Scenario Outline: an invalid releaseDeadline is a misuse defect at run time
    Given resource(acquire, release, { releaseDeadline: <ms> })
    When the resource op runs
    Then the run resolves { kind: 'defect', defect } where defect is a RangeError
    And acquire was never called

    Examples:
      | ms   |
      | -1   |
      | NaN  |

  # ------------------------------------------------------------ shielded acquisition

  @B-Effect-coreconc01-07 @upstream:Effect.test.ts:388 @D-39 @Q-B-coreconc01-05
  Scenario: abort during acquisition lets it finish, releases the value, never runs the using code
    Given a manual clock, acquire waits 100 ms on the clock then returns ok 123, and the using block would log "using"
    And a controller whose signal runs the op
    When the op runs, the controller aborts with "halt" at 10 ms and the clock advances by 100 ms
    Then release was called once with 123
    And "using" was never logged
    And settle reports { kind: "aborted", reason: "halt" }

  @B-Effect-coreconc01-26 @upstream:Effect.test.ts:1483 @D-39 @Q-B-coreconc01-05
  Scenario: the same inside a scope: the acquired value is never leaked
    Given the acquisition of 100 ms inside scope(async () => { await use(resource(acquire, release)) ... }) with a controller
    When the controller aborts at 10 ms and the clock advances by 100 ms
    Then release ran once with the acquired value
    And the run ends aborted

  @B-Effect-coreconc01-09 @upstream:Effect.test.ts:443 @upstream:Effect.test.ts:2737 @upstream:Effect.test.ts:2780 @upstream:Effect.test.ts:2808 @upstream:Effect.test.ts:2845 @D-38 @Q-B-coreconc01-06
  Scenario Outline: shield(op) runs to completion when the caller aborts, then the caller ends aborted
    Given shield(<inner>) run with a controller that aborts with "halt" at 10 ms on a manual clock
    When the clock advances by 100 ms
    Then every step of <inner> ran to its end and release (if any) ran once
    And the caller ended { kind: "aborted", reason: "halt" } only after that, and the inner value was dropped

    Examples:
      | inner                                                         |
      | an acquisition of a resource that takes 100 ms                |
      | sleep(100) followed by a log entry "after sleep"              |
      | a resource use whose using code sleeps 100 ms then logs "after use" |
      | a scope with one child sleeping 100 ms                        |

  @B-Effect-coreconc01-09 @D-38
  Scenario: a defect raised inside the shield wins over the abort
    Given shield(op) where op sleeps 100 ms and then throws Error("inner")
    When the controller aborts at 10 ms and the clock advances by 100 ms
    Then settle reports { kind: "defect", error: that Error }

  @B-Effect-coreconc01-60 @D-39
  Scenario: release is not cut short by an abort that arrives while it runs
    Given release awaits a gate and then logs "release end"
    And the using block finished normally and release is running
    When the caller's controller aborts with "halt" and then the gate opens
    Then "release end" is logged and the op resolves with the using code's ending
    # abort during release cuts nothing

  # ------------------------------------------------------------ release bound

  @B-Effect-coreconc01-26 @D-39 @core-A13 @Q-API-core-09
  Scenario: the default bound is 30 000 ms
    Then DEFAULT_RELEASE_DEADLINE_MS is exactly 30000

  @B-Effect-coreconc01-26 @D-39 @core-A13
  Scenario: a release that exceeds releaseDeadline is a defect naming the deadline
    Given a manual clock, resource(acquire, release, { releaseDeadline: 500 }) and release waits on a gate that stays closed until the end of the scenario
    When the using block finishes and the clock advances by 500 ms
    Then settle's outcome is { kind: "defect", defect } whose defect is a plain Error (not a NamedError one) with a message containing "500"
    And error._tag is undefined
    And the test opens the gate afterwards so that the release can end (nothing is left hanging)

  @B-Effect-coreconc01-26 @D-39 @Q-API-core-09
  Scenario: a release that finishes inside the bound is not affected
    Given releaseDeadline 500 and a release that waits clock.sleep(499) then logs "released"
    When the using block finishes and the clock advances by 499 ms
    Then "released" is logged and the op ends with the using code's ending and no timer is pending

  @B-Effect-coreconc01-26 @D-39 @Q-API-core-09
  Scenario: without an option the default 30 000 ms bound applies
    Given a manual clock and a release that waits on a gate that stays closed until the end of the scenario
    When the using block finishes and the clock advances by 29_999 ms
    Then the op is still pending
    When the clock advances by 1 ms more
    Then the ending is a defect whose message contains "30000"
    And the test opens the gate afterwards so that the release can end

  # ------------------------------------------------------------ cleanup order

  @B-Scope-coreconc03-01 @upstream:Scope.test.ts:6 @D-39
  Scenario: several resources are released last-in first-out, one at a time
    Given a using block that acquires "first", "middle" and "last" with await using, each release logging "<label>:start", awaiting a gate of its own, then "<label>:end"
    When the block exits and only the gate of "last" is opened
    Then the log is ["last:start", "last:end"] with no "middle:start" yet
    When the "middle" gate and then the "first" gate are opened
    Then the final log is last:start, last:end, middle:start, middle:end, first:start, first:end

  @B-Scope-coreconc03-02 @upstream:Scope.test.ts:49 @upstream:Scope.test.ts:66 @upstream:Scope.test.ts:108 @D-39
  Scenario: an abort during cleanup cuts nothing short
    Given a using block with resources "a" (acquired first) and "b" (acquired second), a controller on the run
    And b's release aborts the controller from inside itself, awaits one microtask and logs "b:end"; a's release logs "a:end"
    When the block exits
    Then the log is ["b:end", "a:end"]
    And the op ends aborted with the controller's reason (the abort took effect after cleanup)

  @B-Scope-coreconc03-02 @D-39
  Scenario: an abort that arrives while a cleanup runs still runs every remaining cleanup
    Given resources "a" and "b" as above, b's release awaiting a gate
    When the block exits, the controller aborts while b's release is pending, then the gate opens
    Then both "b:end" and "a:end" are logged in that order and each release ran once
    And the op ends aborted

  @B-Scope-coreconc03-02 @D-39
  Scenario: disposing twice runs release once
    Given a resource r and a body that calls "await r[Symbol.asyncDispose]()" twice and then leaves the using block
    Then release ran exactly once

  @B-Scope-coreconc03-03 @upstream:Scope.test.ts:151 @D-39
  Scenario: one release throws: earlier-acquired resources are still released and the ending is that defect
    Given resources "first", "middle", "last" where middle's release throws Error("release")
    When settle(usingOp) runs
    Then "last" and then "middle" and then "first" were released (all awaited)
    And the outcome is { kind: "defect", error: that same Error instance }

  # ------------------------------------------------------------ combined endings

  @B-Effect-coreconc01-78 @upstream:Effect.test.ts:3568 @D-04 @Q-P01-06 @DL-15 @CC-05 @CF-14 @phase3
  Scenario: the using code fails and release throws as well: the defect is primary, the failure errors
    Given the using code fails with "usage failure" and release throws Error("release-failed")
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: that Error, errors: [ "usage failure" ] }
    # re-base: the statement kept the usage failure as primary; precedence is defect > failure (flag CF-14: QS-17 wording says the failure stays, DL-15(6) says the defect wins; the defect is kept)

  @B-Scope-coreconc03-04 @upstream:Scope.test.ts:172 @D-04 @Q-P01-06 @DL-15 @CF-14 @phase3
  Scenario: a failing body with a throwing cleanup has the same shape
    Given the body fails with "error" and the only cleanup throws "release" (a thrown string)
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: "release", errors: [ "error" ] }

  @B-Effect-coreconc01-78 @D-04 @core-A14 @Q-P01-06 @DL-15 @QS-17 @phase3
  Scenario: abort plus a throwing release is a defect with the abort reason errors
    Given the using code waits on its signal and release throws Error("release-failed")
    When the controller aborts with "halt"
    Then settle reports { kind: "defect", error: that Error, errors: [ "halt" ] }

  @B-Scope-coreconc03-04 @D-04 @Q-P01-06
  Scenario: two throwing releases still end as one defect and neither error is lost
    Given resources "a" and "b", both releases throw their own Error (ea for a, eb for b)
    When settle(usingOp) runs
    Then both releases ran, b first and then a
    And the outcome kind is "defect"
    And ea and eb are both reachable from the outcome (the defect itself and its errors list) without either being modified
    # exact placement (which is primary) follows the native SuppressedError chain handled by core-A14; RED-SPEC pins it once GREEN decides

  # ------------------------------------------------------------ phase 3 additions

  @B-Effect-coreconc01-78 @DL-15 @CC-05 @DV-21 @phase3
  Scenario: the error chain of a failed block and a throwing release follows the platform's SuppressedError shape
    Given a using block that throws Error("body") and a release that throws Error("release")
    When settle(usingOp) runs
    Then the outcome is { kind: "defect", error: Error("release"), errors: [ Error("body") ] }
    And the pair matches what a native "await using" block reports: a SuppressedError whose error is the release Error and whose suppressed is the body Error

  @B-Effect-coreconc01-77 @DL-34 @DL-15 @phase3
  Scenario: resource adds a typed acquire failure that native await using cannot express
    Given acquire is an op that fails with the typed failure "no-connection"
    And a native "await using" over a plain disposable whose factory throws Error("no-connection")
    When both blocks run inside ops and are settled
    Then the resource block ends { kind: "failure", error: "no-connection" }
    And the native block ends { kind: "defect", error: Error("no-connection") }
    # documents why resource exists next to the native path (DL-34); both release nothing that was never acquired

  @B-Effect-coreconc01-77 @DL-34 @phase3
  Scenario: the native AsyncDisposableStack path and resource release in the same order
    Given a using block with an AsyncDisposableStack holding "x" and a resource "y" acquired after it
    When the block exits normally
    Then the release log is ["y:release", "x:release"]

  @B-FileSystem-misc01-01 @D-39 @phase3
  Scenario Outline: the temp directory recipe leaves no directory behind after any ending
    Given tempDir = resource(() => mkdtemp(join(parent, "prefix-")), (d) => rm(d, { recursive: true, force: true })) with a real temporary parent directory
    And a using block that records the path, checks that it exists and then ends <ending>
    When settle(usingOp) runs
    Then inside the block the path existed and started with the parent and the prefix
    And after the op ended the path no longer exists
    And the outcome is <expected>

    Examples:
      | ending                             | expected                                  |
      | by returning "v"                   | { kind: "ok", value: "v" }                |
      | by failing with "e"                | { kind: "failure", error: "e" }           |
      | by throwing Error("d")             | { kind: "defect", error: that Error }     |
      | because the run is aborted with "a" | { kind: "aborted", reason: "a" }          |

  @B-FileSystem-misc01-01 @D-39 @phase3
  Scenario: a temp directory that was already removed does not turn the release into a defect
    Given the same tempDir recipe and a using block that deletes the directory itself before it ends
    When settle(usingOp) runs
    Then the outcome is { kind: "ok", value: "done" }
    And no defect appeared, because the recipe's rm passes force true

  @B-FileSystem-misc01-01 @D-39 @phase3
  Scenario: a temp file recipe lives inside its own temp directory and both are gone afterwards
    Given tempFile = a resource that creates a temp directory, writes "file.txt" into it and removes the directory on release
    When a using block reads the file and ends
    Then the file content was readable inside the block and its name ends with ".txt"
    And after the op the directory and the file no longer exist

  @B-Effect-coreconc01-60 @DV-06 @CC-02 @phase3
  Scenario: a using code that ignores the abort delays the release until it has stopped
    Given a gate and a using code that awaits the gate without looking at its signal and then returns "done"
    And a controller on the run
    When the controller aborts with "halt" while the using code waits
    Then release has not run and the op is pending
    When the test opens the gate
    Then release ran once with the resource and the op settles { kind: "ok", value: "done" }
    # the abort is a request; a body that never notices it keeps its value (Q-RP-09), release runs after the body

  @B-Scope-coreconc03-01 @DL-15 @phase3
  Scenario: nothing is disposed twice when a cleanup of an earlier resource throws
    Given resources "a" then "b" where b's release throws Error("b-broke") and a's release logs "a:end"
    When settle(usingOp) runs
    Then the log holds "a:end" exactly once and b's release ran exactly once
    And the outcome is { kind: "defect", error: Error("b-broke") }

  # ------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-26 @D-39
  Scenario: an already aborted caller signal never calls acquire
    Given a signal aborted with "gone"
    When the resource op runs with it
    Then the run resolves { kind: 'aborted', reason: "gone" } and acquire and release were not called

  @B-Effect-coreconc01-07 @D-39
  Scenario: acquire fails while the caller is aborted: the failure is dropped, nothing is released
    Given a manual clock, acquire waits 100 ms then fails with "no-conn" and the controller aborts at 10 ms
    When the clock advances by 100 ms
    Then settle reports { kind: "aborted", reason: the abort reason } and release was never called
    # no value was acquired, so there is nothing to release
```
