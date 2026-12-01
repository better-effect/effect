/*
# core/timeout

Source: T-139, rewritten by T-617 (phase 3, wave P3-A). Contract: docs/architecture/phase2/core.d.ts (`timeout`, `TimeoutLimitError`), core.md S-core-06, S-core-44, S-core-45, S-core-46.
Phase 3 rewrite (T-617): at the deadline the op's signal aborts and `timeout` WAITS until the op has stopped, then ends with `TimeoutLimitError { ms }` or the `orElse` result (Effect parity, migration SP-04; CC-02 rule 3; DL-15 guarantee 3; DL-17; DV-06; QG-15; CF-06). Ledger rows B-Effect-coreconc01-02, -45 and -53 were re-based in the ledger to "returns at the deadline" (pre-propagation, D-03 / Q-API-core-06 premise); the scenarios below re-state them with the same row ids and the tag @phase3. Flags: D-03 `TimeoutLimitError { ms }` typed failure kept; core-A18 RangeError for a negative or NaN limit (a misuse defect, reported by `run` as a defect outcome); core-A8 (late defect re-raise) is obsolete because nothing is abandoned. `run` never rejects (DL-27): the outcome forms are `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }`, `{ kind: 'aborted', reason }`. An op that ignores its signal keeps `timeout` pending; the bound for that lives in an enclosing `scope` with `abandonAfter` (wave B). Every scenario with such an op releases it through a gate it opens itself, so no spec can hang.
Vocabulary: "neverOp" in a scenario below is an op that waits on its own signal and ends (rejecting with signal.reason) when that signal aborts; it is abort-aware, so `timeout` can finish. An op that does not look at its signal is always named "ignores its signal" and has a gate.
Test support assumed (RED-SPEC): a manual clock implementing Clock (`advance(ms)`, `pending()` = number of timers not yet fired or cleared), a `deferred()`, a `gate()`, an unhandled-rejection probe (collects process-level `unhandledRejection` events), and a helper `watch(label)` op that records its own abort in a shared `log` array.

```gherkin
@core @timeout
Feature: core/timeout
  As a developer bounding slow work
  I want timeout(op, ms) to cut an op off at a deadline on the run's clock
  so that a stuck dependency becomes a typed failure or a fallback value instead of a hang.

  # ------------------------------------------------------------ op finishes first

  @B-Effect-coreconc01-51 @B-TestClock-coreconc05-04 @upstream:Effect.test.ts:2411 @upstream:TestClock.test.ts:99 @D-11
  Scenario: an op that finishes first clears the timer and leaves nothing pending
    Given a manual clock
    And an op "quick" that returns ok 5 without waiting
    When timeout(quick, 60_000) runs with that clock
    Then the result is { kind: 'ok', value: 5 }
    And clock.pending() is 0
    When the clock then advances by 120_000 ms
    Then the clock never stops at the 60_000 ms mark (no timer fires, the advance moves straight to 120_000)

  @B-Effect-coreconc01-51 @upstream:Effect.test.ts:2411
  Scenario: shield(timeout(noop, 20_000)) settles at once and leaves no timer
    Given a manual clock and an op that returns ok undefined
    When shield(timeout(noop, 20_000)) runs
    Then the result is { kind: 'ok', value: undefined }
    And clock.pending() is 0

  @B-Effect-coreconc01-50 @upstream:Effect.test.ts:2374
  Scenario: a typed failure of the op passes through untouched
    Given an op that fails with the string "nope" after 5 ms on a manual clock
    When timeout(op, 100) runs and the clock advances by 5 ms
    Then the result is { kind: 'failure', error: "nope" }
    And clock.pending() is 0

  @B-Effect-coreconc01-51 @D-03 @DL-27 @phase3
  Scenario: a defect of the op passes through as a defect outcome with the same value
    Given an op that throws the Error instance "boom"
    When timeout(op, 100) runs
    Then the run resolves { kind: 'defect', defect } with error being that same Error instance
    And clock.pending() is 0

  # ------------------------------------------------------------ deadline first

  @B-Cause-coreconc01-06 @B-Effect-coreconc01-50 @upstream:Cause.test.ts:880 @upstream:Effect.test.ts:2434 @D-03 @D-11 @D-21 @phase3
  Scenario: deadline passes first, no orElse: typed TimeoutLimitError failure and the op is aborted
    Given a manual clock
    And "watch" is an op that waits on clock.sleep(60_000) with its own signal and records its abort reason
    When timeout(watch, 50) runs and the clock advances by 50 ms
    Then the result is a failure outcome whose error is an instance of TimeoutLimitError
    And error.name is "TimeoutLimitError" and error.ms is 50 and error instanceof Error is true
    And error.message contains "50"
    And the abort reason recorded by the op is a TimeoutLimitError instance with ms 50
    And clock.pending() is 0

  @B-Cause-coreconc01-06 @B-Effect-coreconc01-72 @upstream:Cause.test.ts:880 @D-03 @Q-C08-01
  Scenario: the TimeoutLimitError failure can be told apart from other failures by tag
    Given an op that can fail with "other" at 10 ms or time out at 20 ms
    When settle(timeout(op, 20)) runs once with a 10 ms failure and once with a 40 ms body
    Then the first outcome is { kind: "failure", error: "other" }
    And the second outcome is a failure whose error has name "TimeoutLimitError"
    And JSON.stringify of the TimeoutLimitError error equals {"name":"TimeoutLimitError","ms":20}

  @B-Cause-coreconc01-06 @B-Effect-coreconc01-72 @D-03 @phase3
  Scenario: the TimeoutLimitError failure is a plain typed failure that recover can handle by tag
    Given recover(timeout(slowOp, 20), { TimeoutLimitError: (e) => e.ms }) with slowOp waiting 60_000 ms on the manual clock
    When it runs and the clock advances by 20 ms
    Then the result is { kind: 'ok', value: 20 }

  @B-Cause-coreconc01-06 @B-Effect-coreconc01-02 @upstream:Effect.test.ts:106 @DL-15 @DL-17 @DV-06 @CC-02 @CF-06 @D-03 @Q-API-core-06 @phase3
  Scenario: an op that ignores its signal keeps timeout pending after the deadline until the op stops
    # ledger pre-propagation: the old text ended at the deadline while the gate was still closed (D-03 premise changed by DL-17)
    Given a manual clock and a gate
    And an op "stubborn" that ignores its signal, waits on the gate and then returns ok "late"
    When timeout(stubborn, 30) runs and the clock advances by 30 ms
    Then after ten event-loop turns the run is still pending
    When the test opens the gate
    Then the result is { kind: 'failure', error: TimeoutLimitError { ms: 30 } } and the value "late" was discarded

  @B-Effect-coreconc01-02 @upstream:Effect.test.ts:106 @DL-15 @DV-06 @CC-02 @CF-06 @D-03 @phase3
  Scenario: timeout waits for the asynchronous abort cleanup of the op before it settles
    # ledger pre-propagation: the row was re-based to "settles at once"; the original (wait for cleanup) is the phase 3 behaviour
    Given an op whose abort handler starts a cleanup that finishes only when a gate opens, and records "cleanup-done" afterwards
    When timeout(op, 10) runs and the clock advances by 10 ms
    Then the run is still pending and "cleanup-done" is not yet recorded
    When the gate is opened
    Then "cleanup-done" is recorded before the run resolves
    And the result is { kind: 'failure', error: TimeoutLimitError { ms: 10 } }
    # the all and race parts of B-Effect-coreconc01-02 are covered in their own features

  @B-Effect-coreconc01-02 @CF-06 @D-03 @phase3
  Scenario: a late value of an op that was told to stop is discarded and nothing is left unhandled
    Given a gate, a manual clock and an op that ignores its signal, waits on the gate and returns ok "late"
    When timeout(op, 10) runs, the clock advances by 10 ms and then the gate opens
    Then the result is { kind: 'failure', error: TimeoutLimitError { ms: 10 } }
    And the unhandled-rejection probe collected nothing

  @B-Effect-coreconc01-02 @CF-06 @DL-15 @D-03 @phase3
  Scenario: an op that fails with its own typed failure after the deadline still ends as TimeoutLimitError
    Given a gate, a manual clock and an op that ignores its signal, waits on the gate and then fails with "too late"
    When timeout(op, 10) runs, the clock advances by 10 ms and then the gate opens
    Then the result is { kind: 'failure', error: TimeoutLimitError { ms: 10 } }
    # the deadline passed first: the late typed failure is discarded like a late value (Effect parity)

  @B-Effect-coreconc01-02 @CF-06 @DL-15 @QS-19 @D-03 @phase3
  Scenario: a defect of an op that stops after the deadline is reported, with the TimeoutLimitError kept as errors
    # core-A8 (late defect re-raised as an unhandled rejection) is obsolete: nothing is abandoned any more; precedence defect > failure (DL-15, flagged: our proposal for the combination with TimeoutLimitError)
    Given a gate, a manual clock and an op that ignores its signal, waits on the gate and then throws Error("late-defect")
    When settle(timeout(op, 10)) runs, the clock advances by 10 ms and then the gate opens
    Then the outcome is { kind: 'defect', defect: that Error("late-defect") instance }
    And errors holds one TimeoutLimitError with ms 10
    And the unhandled-rejection probe collected nothing

  @B-Effect-coreconc01-02 @CF-06 @D-03 @phase3
  Scenario: the abort rejection of a cooperative op is consumed by timeout and nothing is unhandled
    Given an op that waits on clock.sleep(60_000) with its signal
    When timeout(op, 10) runs and the clock advances by 10 ms
    Then the result is the TimeoutLimitError failure
    And the unhandled-rejection probe collected nothing

  @B-Effect-coreconc01-53 @upstream:Effect.test.ts:2469 @DL-15 @DV-06 @CF-06 @D-03 @Q-B-coreconc01-06 @Q-C08-01 @phase3
  Scenario: timeout over a shielded op waits for the shielded source, then fails TimeoutLimitError with the value discarded
    # ledger pre-propagation: the row was re-based to "settles at once at the deadline"
    Given a manual clock and a gate
    And "src" waits on the gate and returns ok "src-value"
    When timeout(shield(src), 10) runs and the clock advances by 10 ms
    Then the run is still pending (the shield hides the abort from src)
    When the gate is opened
    Then the result is { kind: 'failure', error: TimeoutLimitError { ms: 10 } }
    And "src" has run to completion and its value "src-value" does not appear in the result

  # ------------------------------------------------------------ deadline 0

  @B-Effect-coreconc01-46 @upstream:Effect.test.ts:2235 @D-03
  Scenario: an op that can complete without waiting wins over a 0 ms deadline
    Given an op that returns ok "now" without awaiting anything abort-aware
    And an orElse that records that it was called
    When timeout(op, 0, { orElse }) runs
    Then the result is { kind: 'ok', value: "now" }
    And orElse was not called

  @B-Effect-coreconc01-45 @upstream:Effect.test.ts:2184 @D-03 @Q-API-core-06 @CF-06 @DL-15 @phase3
  Scenario: deadline 0 with a never-ending op calls orElse once per run, after the op has stopped
    # ledger pre-propagation: the row says orElse is called without waiting for the op's cleanup; phase 3 waits (Effect parity)
    Given an op "never" that waits on its signal and has "finally { log.push('cleanup') }", and records "aborted" when the signal fires
    And an orElse that records "fallback" and returns the object token T
    When timeout(never, 0, { orElse }) runs
    Then the result is { kind: 'ok', value: T } with value identical to T
    And the log is ["aborted", "cleanup", "fallback"] in this order
    When the same timeout op is run a second time
    Then orElse has been called twice in total and each run returned T

  @B-Effect-coreconc01-45 @DL-15 @DV-06 @CF-06 @phase3
  Scenario: orElse is not called while the aborted op is still stopping
    Given a gate, an op that waits on its signal and then in "finally" awaits the gate, and an orElse spy
    When timeout(op, 10, { orElse }) runs and the clock advances by 10 ms
    Then the orElse spy was not called and the run is pending
    When the gate opens
    Then the orElse spy was called exactly once and the run resolves with its value

  # ------------------------------------------------------------ fallback

  @B-Effect-coreconc01-50 @upstream:Effect.test.ts:2383 @D-03
  Scenario: orElse returning a plain value replaces the op after the deadline
    Given a manual clock and the op sleep(60_000)
    When timeout(sleepOp, 10, { orElse: () => undefined }) runs and the clock advances by 10 ms
    Then the result is { kind: 'ok', value: undefined }
    And clock.pending() is 0

  @B-Effect-coreconc01-47 @upstream:Effect.test.ts:2249 @Q-API-core-01
  Scenario: once the fallback has started, the op cannot win
    Given a manual clock and a gate
    And the source sleeps 10 ms, then writes "source-continued" to the log, then returns ok "source"
    And the fallback is an op that waits on the gate and returns ok "fallback", recording its own abort
    When timeout(source, 5, { orElse: () => fallbackOp }) runs and the clock advances by 5 ms
    Then the source's signal is aborted and "source-continued" is never logged
    When the clock advances by 10 ms and then the gate opens
    Then the result is { kind: 'ok', value: "fallback" }
    And the fallback was not aborted

  @B-Effect-coreconc01-47 @Q-API-core-01
  Scenario: orElse returning an op that fails ends in that typed failure
    Given orElse returns an op that fails with "fallback-failed"
    When timeout(neverOp, 10, { orElse }) runs and the clock advances by 10 ms
    Then the result is { kind: 'failure', error: "fallback-failed" }

  @B-Effect-coreconc01-48 @upstream:Effect.test.ts:2291 @D-36
  Scenario: source and fallback see the caller's deps, a provide inside the op does not leak
    Given caller deps { tag: "caller" }
    And the source is provide(inner, { tag: "inner" }) where inner records deps.tag then never ends
    And the fallback op records deps.tag and returns ok "done"
    When timeout(source, 10, { orElse: () => fallback }) runs with the caller's deps and the clock advances by 10 ms
    Then the recorded tags are ["inner", "caller"]
    And a following op in the same run sees the tag "caller"
    # the tracing-span half of the upstream test is dropped; core has no span

  @B-Effect-coreconc01-48 @D-36
  Scenario: the fallback receives the caller's signal and clock
    Given a context with a signal S and a manual clock C
    And the fallback op records its ctx.signal and the value of clock.now()
    When timeout(neverOp, 10, { orElse: () => fallback }) runs with that context and the clock advances by 10 ms
    Then the fallback's signal is not aborted and aborts when S aborts (linked, not the op's aborted one)
    And the recorded now equals C.now()

  @B-Effect-coreconc01-49 @upstream:Effect.test.ts:2342
  Scenario: caller abort while the fallback runs aborts the fallback and ends aborted
    Given a controller, a manual clock and a fallback op waiting on its signal that records "fallback-cleanup" when aborted
    And orElse is a counter-instrumented function
    When settle(timeout(neverOp, 10, { orElse: () => fallback })) runs with the controller's signal, the clock advances by 10 ms and then the controller aborts with "halt"
    Then the outcome is { kind: "aborted", reason: "halt" }
    And "fallback-cleanup" is recorded before the run settled
    And orElse was called exactly once
    And the source op had already been stopped

  @B-Effect-coreconc01-50 @upstream:Effect.test.ts:2447 @D-03
  Scenario: orElse that throws is a defect
    Given orElse throws Error("fallback-broke")
    When settle(timeout(neverOp, 10, { orElse })) runs and the clock advances by 10 ms
    Then the outcome is { kind: "defect", error: that same Error instance }

  @B-Effect-coreconc01-50 @upstream:Effect.test.ts:2434
  Scenario: without orElse the source is aborted at the deadline and the result is the TimeoutLimitError failure
    Given a source that registers an abort listener and waits forever
    When timeout(source, 10) runs and the clock advances by 10 ms
    Then the abort listener ran exactly once
    And the result is { kind: 'failure', error: TimeoutLimitError { ms: 10 } }

  @B-Effect-coreconc01-45 @core-A8
  Scenario: orElse is called with no argument and this is undefined
    Given orElse is a regular function that records arguments.length and this
    When timeout(neverOp, 1, { orElse }) runs and the clock advances by 1 ms
    Then it recorded 0 arguments and this === undefined

  # ------------------------------------------------------------ http recipe

  @B-HttpClient-coreother02-03 @upstream:HttpClient.test.ts:187 @D-11 @Q-C08-01 @DL-29 @phase3
  Scenario: a read that stalls mid-response is cut at the deadline through the op's signal
    Given a manual clock
    And fetchStub is a signal-aware async function that returns "chunk-1" and then waits until its signal aborts, recording the abort, and then rejects with signal.reason
    And read = airlock({ classify: (cause) => new NetFailed({ cause }) })((signal) => fetchStub(signal))
    When timeout(read, 50) runs and the clock advances by 50 ms
    Then the result is a failure with error.name "TimeoutLimitError" and ms 50 (not a NetFailed)
    And fetchStub saw its signal abort and the signal's reason is a TimeoutLimitError with ms 50
    And the unhandled-rejection probe collected nothing
    # no real waiting: the manual clock controls the deadline; the row says about 50 ms of real time, the fake clock version is the same behaviour

  @B-HttpClient-http01-20 @D-03 @DL-29 @CF-06 @phase3
  Scenario: a send that never answers but honours the signal ends as TimeoutLimitError { ms: 5000 } with the fetch signal aborted
    Given a manual clock and send = airlock({ classify })((signal) => new Promise((resolve, reject) => { signal.addEventListener("abort", () => reject(signal.reason)) }))
    And a recorded copy of the signal that reached the send
    When settle(timeout(send, 5_000)) runs and the clock advances by 5_000 ms
    Then the outcome is { kind: "failure", error: TimeoutLimitError { ms: 5000 } } and not a classified network error
    And the signal that reached the send is aborted

  @B-HttpClient-http01-20 @DL-15 @DV-06 @CF-06 @phase3
  Scenario: a send that ignores the signal keeps the result pending until the send answers or fails
    Given a manual clock, a gate, and send = airlock({ classify })(() => gateOpensWith("reply"))
    When timeout(send, 5_000) runs and the clock advances by 5_000 ms
    Then the run is still pending after ten event-loop turns
    When the test opens the gate
    Then the result is { kind: 'failure', error: TimeoutLimitError { ms: 5000 } }
    # an airlock waits for the call, then ends aborted; timeout then reports the deadline

  # ------------------------------------------------------------ stack safety

  @B-Effect-coreconc01-72 @upstream:Effect.test.ts:3373 @core-A17
  Scenario: an op that endlessly uses itself runs until the timeout stops it, without stack overflow
    Given a manual clock
    And loop = op('timeout-275')(async ({ use }) => { await use(loop); }) with a counter incremented per level and a sleep(0) every 1000 levels so the clock can be advanced
    When timeout(loop, 50, { orElse: () => "stopped" }) runs and the test advances the clock by 50 ms
    Then the result is { kind: 'ok', value: "stopped" }
    And the loop saw the abort at its next sleep(0) or use and stopped before orElse ran
    And no RangeError about the call stack was raised
    And the counter is greater than 10_000

  @B-Effect-coreconc01-72 @upstream:Effect.test.ts:3382 @core-A17
  Scenario: map nested 100 000 levels deep completes
    Given o0 = an op returning ok 0 and o(i+1) = map(o(i), (n) => n + 1) built in a loop up to 100000
    When run(o100000) runs
    Then the result is { kind: 'ok', value: 100000 }

  # ------------------------------------------------------------ invalid and exceptional

  @B-Effect-coreconc01-46 @core-A18 @D-21 @DL-27 @phase3
  Scenario Outline: a negative or NaN limit is a misuse defect
    When timeout(op, <ms>) is built (it does not throw) and run
    Then the run resolves { kind: 'defect', defect } where defect is a RangeError
    And the op body was never called
    And no timer was created

    Examples:
      | ms   |
      | -1   |
      | -0.5 |
      | NaN  |

  @B-Effect-coreconc01-46 @core-A18 @D-21
  Scenario: Infinity means no deadline
    Given a manual clock and an op that returns ok 1 after 1_000_000 ms of clock time
    When timeout(op, Infinity) runs and the clock advances by 1_000_000 ms
    Then the result is { kind: 'ok', value: 1 }
    And no timer was ever registered for the deadline (only the op's own sleep)

  @B-Effect-coreconc01-51 @D-03 @DL-27 @phase3
  Scenario: caller abort during the op aborts the op with the caller's reason and the run ends aborted with it
    Given a controller, a manual clock and an op waiting on its signal that records the reason it saw
    When timeout(op, 1_000) runs with the controller's signal and the controller aborts with "halt"
    Then the run resolves { kind: 'aborted', reason: "halt" }
    And the op recorded "halt"
    And clock.pending() is 0
    And no abort listener added by timeout is left on the controller's signal

  @B-Effect-coreconc01-51 @D-03 @DL-27 @phase3
  Scenario: an already aborted caller signal means the op is never started
    Given a signal already aborted with reason "gone"
    When timeout(op, 100) runs with it
    Then the run resolves { kind: 'aborted', reason: "gone" }
    And the op body was never called and clock.pending() is 0

  @B-Effect-coreconc01-51 @D-11
  Scenario: the deadline waits on the run's clock, not on real timers
    Given a manual clock that does not advance
    When timeout(neverOp, 10) runs and 50 ms of real time pass
    Then the run is still pending
    When the manual clock advances by 10 ms
    Then the run resolves with the TimeoutLimitError failure

  @B-Effect-coreconc01-45 @D-03
  Scenario: TimeoutLimitError error carries the configured ms and a readable message
    Given a new TimeoutLimitError({ ms: 250 })
    Then name is "TimeoutLimitError" and name is "TimeoutLimitError" and ms is 250 and message mentions 250
    And it is an instance of Error

  @B-Effect-coreconc01-45 @DL-15 @DV-06 @CF-06 @phase3
  Scenario: caller abort while the aborted op is still stopping ends aborted, not TimeoutLimitError
    Given a gate, a manual clock, a controller and an op that waits on its signal and then awaits the gate in "finally"
    When timeout(op, 10) runs with the controller's signal, the clock advances by 10 ms and then the controller aborts with "halt"
    Then the run is still pending (the op has not stopped)
    When the gate opens
    Then the run resolves { kind: 'aborted', reason: "halt" }
    And errors holds the TimeoutLimitError with ms 10
    # flagged: our proposal for a caller abort that arrives after the deadline (precedence abort is lowest, DL-15, but the caller's request wins as the reason)

  @B-Effect-coreconc01-46 @DL-25 @phase3
  Scenario: options come last and the deadline is a plain number of milliseconds
    Then timeout(op, 100, { orElse }) is the only way to give a fallback (no third positional function)
    And timeout(op, "100ms") and timeout(op, 100, () => 1) are compile errors
```

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { op } from '../src/op.ts';
import { settle } from '../src/outcome.ts';
import { provide } from '../src/provide.ts';
import { recover } from '../src/recover.ts';
import { run } from '../src/run.ts';
import { shield } from '../src/shield.ts';
import { NamedError, TimeoutLimitError } from '../src/named-error.ts';
import { timeout } from '../src/timeout.ts';
import { map } from '../src/transform.ts';
import type { Result } from '../src/result.ts';
import type { Op, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { typeOnly } from './support/expect-type.ts';
import type { Deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import {
  abortAware,
  defectOf,
  delayed,
  early,
  failAfter,
  failing,
  flushAll,
  reasonOf,
  returning,
  suppressedOf,
  throwing,
  untilAborted,
} from './support/ops.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

// ---------------------------------------------------------------- fixtures

/** Rstest limit for every test that waits on a cooperative abort: a hang fails fast instead of blocking the run. */
const SPEC_TIMEOUT_MS = 3000;
const TEN_TURNS = 10;

class NetFailed extends NamedError('NetFailed')<{ cause: unknown }> {}

/** Runs the body with a gate that is always opened afterwards, so a failing assertion never leaves an op hanging. */
async function withGate(body: (gate: Deferred<undefined>) => Promise<void>): Promise<void> {
  const gate = deferred<undefined>();
  try {
    await body(gate);
  } finally {
    gate.resolve(undefined);
  }
}

/** Starts a run and lets it reach its first wait. */
async function started<A, E>(target: Op<A, E>, ctx?: RunContext) {
  const pending = early(run(target, {}, ctx));
  await flushAll();
  return { pending, probe: settledProbe(pending) };
}

/** An op that ignores its signal: waits on the gate, then ends with the given value. */
function ignoring<A>(gate: Deferred<undefined>, value: A): Op<A> {
  return op('timeout-420')(async () => {
    await gate.promise;
    return value;
  });
}

/** Waits on the run clock with its own signal and records the reason it saw when aborted. */
function watching(ms: number, reasons: unknown[]): Op<void> {
  return op('timeout-428')(async (ctx) => {
    try {
      await ctx.sleep(ms);
    } catch (thrown) {
      reasons.push(thrown);
      throw thrown;
    }
  });
}

/** Waits for its signal; records the abort at once and the end of its finally block as cleanup. */
function neverWithLog(log: string[], label = 'never'): Op<void> {
  return op('timeout-440')(async (ctx) => {
    ctx.signal.addEventListener(
      'abort',
      () => {
        log.push(`${label}:aborted`);
      },
      { once: true },
    );
    try {
      await untilAborted(ctx.signal);
    } finally {
      log.push(`${label}:cleanup`);
    }
  });
}

/** Waits for its signal, then holds the stop open on the gate. */
function stoppingOnGate(gate: Deferred<undefined>): Op<void> {
  return op('timeout-458')(async (ctx) => {
    try {
      await untilAborted(ctx.signal);
    } finally {
      await gate.promise;
    }
  });
}

function expectTimeout(outcome: Result<unknown, unknown>, ms: number): void {
  expect(outcome.kind).toBe('failure');
  if (outcome.kind !== 'failure') return;
  expect(outcome.error).toBeInstanceOf(TimeoutLimitError);
  expect(outcome.error).toMatchObject({ name: 'TimeoutLimitError', ms });
}

function timeoutMs(value: unknown): number | undefined {
  return value instanceof TimeoutLimitError ? value.ms : undefined;
}

describe('core/timeout', () => {
  // ------------------------------------------------------------------ op finishes first

  it('[B-Effect-coreconc01-51] [B-TestClock-coreconc05-04] an op that finishes first clears the timer and leaves nothing pending', async () => {
    const clock = manualClock();
    expect(await run(timeout(returning(5), 60_000), {}, { clock })).toEqual({
      kind: 'ok',
      value: 5,
    });
    expect(clock.pending()).toBe(0);
    await clock.advance(120_000);
    expect(clock.monotonic()).toBe(120_000);
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-51] shield(timeout(noop, 20_000)) settles at once and leaves no timer', async () => {
    const clock = manualClock();
    expect(await run(shield(timeout(returning(undefined), 20_000)), {}, { clock })).toEqual({
      kind: 'ok',
      value: undefined,
    });
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-50] a typed failure of the op passes through untouched', async () => {
    const clock = manualClock();
    const { pending } = await started(timeout(failAfter(5, 'nope'), 100), {
      clock,
    });
    await clock.advance(5);
    expect(await pending).toEqual({ kind: 'failure', error: 'nope' });
    expect(clock.pending()).toBe(0);
  });

  it('[B-Effect-coreconc01-51] a defect of the op passes through as a defect outcome with the same value', async () => {
    const clock = manualClock();
    const boom = new Error('boom');
    const outcome = await run(timeout(throwing(boom), 100), {}, { clock });
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(boom);
    expect(clock.pending()).toBe(0);
  });

  // ------------------------------------------------------------------ deadline first

  it(
    '[B-Cause-coreconc01-06] deadline passes first, no orElse: typed TimeoutLimitError failure and the op is aborted',
    async () => {
      const clock = manualClock();
      const reasons: unknown[] = [];
      const { pending } = await started(timeout(watching(60_000, reasons), 50), { clock });
      await clock.advance(50);
      const outcome = await pending;
      expectTimeout(outcome, 50);
      const error = outcome.kind === 'failure' ? outcome.error : undefined;
      expect(error).toBeInstanceOf(Error);
      expect(error instanceof Error ? error.message : '').toContain('50');
      expect(reasons).toHaveLength(1);
      expect(reasons[0]).toBeInstanceOf(TimeoutLimitError);
      expect(timeoutMs(reasons[0])).toBe(50);
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Cause-coreconc01-06] the TimeoutLimitError failure can be told apart from other failures by tag',
    async () => {
      const clock = manualClock();
      const fastFailure = await started(timeout(failAfter(10, 'other'), 20), {
        clock,
      });
      await clock.advance(10);
      expect(await fastFailure.pending).toEqual({
        kind: 'failure',
        error: 'other',
      });

      const slow = await started(settle(timeout(delayed(40, 'x'), 20)), {
        clock,
      });
      await clock.advance(20);
      const settled = await slow.pending;
      expect(settled.kind).toBe('ok');
      if (settled.kind !== 'ok') return;
      expectTimeout(settled.value, 20);
      const error = settled.value.kind === 'failure' ? settled.value.error : undefined;
      expect(JSON.stringify(error)).toBe('{"name":"TimeoutLimitError","ms":20}');
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Cause-coreconc01-06] the TimeoutLimitError failure is a plain typed failure that recover can handle by tag',
    async () => {
      const clock = manualClock();
      const recovered = recover(timeout(delayed(60_000, 'slow'), 20), {
        TimeoutLimitError: (error) => error.ms,
      });
      const { pending } = await started(recovered, { clock });
      await clock.advance(20);
      expect(await pending).toEqual({ kind: 'ok', value: 20 });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Cause-coreconc01-06] [B-Effect-coreconc01-02] an op that ignores its signal keeps timeout pending after the deadline until the op stops',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const { pending, probe } = await started(timeout(ignoring(gate, 'late'), 30), { clock });
        await clock.advance(30);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        const outcome = await pending;
        expectTimeout(outcome, 30);
        expect(JSON.stringify(outcome)).not.toContain('late');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] timeout waits for the asynchronous abort cleanup of the op before it settles',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const log: string[] = [];
        const target = op('target')(async (ctx) => {
          ctx.signal.addEventListener(
            'abort',
            () => {
              void gate.promise.then(() => {
                log.push('cleanup-done');
              });
            },
            { once: true },
          );
          try {
            await untilAborted(ctx.signal);
          } finally {
            await gate.promise;
          }
        });
        const { pending, probe } = await started(timeout(target, 10), {
          clock,
        });
        await clock.advance(10);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        expect(log).not.toContain('cleanup-done');
        gate.resolve(undefined);
        const outcome = await pending;
        expect(log).toContain('cleanup-done');
        expectTimeout(outcome, 10);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] a late value of an op that was told to stop is discarded and nothing is left unhandled',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const seen = await collectUnhandled(async () => {
          const { pending } = await started(timeout(ignoring(gate, 'late'), 10), { clock });
          await clock.advance(10);
          gate.resolve(undefined);
          expectTimeout(await pending, 10);
        });
        expect(seen).toEqual([]);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] an op that fails with its own typed failure after the deadline still ends as TimeoutLimitError',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const target = op<{ errors: string }>('target')(async (ctx) => {
          await gate.promise;
          return ctx.fail('too late');
        });
        const { pending } = await started(timeout(target, 10), { clock });
        await clock.advance(10);
        gate.resolve(undefined);
        expectTimeout(await pending, 10);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] a defect of an op that stops after the deadline is reported, with the TimeoutLimitError kept as errors',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const late = new Error('late-defect');
        const target = op('target')(async () => {
          await gate.promise;
          throw late;
        });
        const seen = await collectUnhandled(async () => {
          const { pending } = await started(settle(timeout(target, 10)), {
            clock,
          });
          await clock.advance(10);
          gate.resolve(undefined);
          const outer = await pending;
          expect(outer.kind).toBe('ok');
          if (outer.kind !== 'ok') return;
          expect(outer.value.kind).toBe('defect');
          expect(defectOf(outer.value)).toBe(late);
          const errors = suppressedOf(outer.value);
          expect(errors).toHaveLength(1);
          expect(errors?.[0]).toBeInstanceOf(TimeoutLimitError);
          expect(timeoutMs(errors?.[0])).toBe(10);
        });
        expect(seen).toEqual([]);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-02] the abort rejection of a cooperative op is consumed by timeout and nothing is unhandled',
    async () => {
      const clock = manualClock();
      const seen = await collectUnhandled(async () => {
        const { pending } = await started(timeout(delayed(60_000, 'x'), 10), {
          clock,
        });
        await clock.advance(10);
        expectTimeout(await pending, 10);
      });
      expect(seen).toEqual([]);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-53] timeout over a shielded op waits for the shielded source, then fails TimeoutLimitError with the value discarded',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        let finished = false;
        const src = op('src')(async () => {
          await gate.promise;
          finished = true;
          return 'src-value';
        });
        const { pending, probe } = await started(timeout(shield(src), 10), {
          clock,
        });
        await clock.advance(10);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        const outcome = await pending;
        expectTimeout(outcome, 10);
        expect(finished).toBe(true);
        expect(JSON.stringify(outcome)).not.toContain('src-value');
      });
    },
    SPEC_TIMEOUT_MS,
  );

  // ------------------------------------------------------------------ deadline 0

  it('[B-Effect-coreconc01-46] an op that can complete without waiting wins over a 0 ms deadline', async () => {
    const clock = manualClock();
    let called = 0;
    const outcome = await run(
      timeout(returning('now'), 0, {
        orElse: () => {
          called += 1;
          return 'fallback';
        },
      }),
      {},
      { clock },
    );
    expect(outcome).toEqual({ kind: 'ok', value: 'now' });
    expect(called).toBe(0);
  });

  it(
    '[B-Effect-coreconc01-45] deadline 0 with a never-ending op calls orElse once per run, after the op has stopped',
    async () => {
      const clock = manualClock();
      const log: string[] = [];
      const token = { id: 'T' };
      const guarded = timeout(neverWithLog(log), 0, {
        orElse: () => {
          log.push('fallback');
          return token;
        },
      });
      const first = await started(guarded, { clock });
      await clock.advance(0);
      const outcome = await first.pending;
      expect(outcome.kind).toBe('ok');
      expect(outcome.kind === 'ok' ? outcome.value : undefined).toBe(token);
      expect(log).toEqual(['never:aborted', 'never:cleanup', 'fallback']);
      const second = await started(guarded, { clock });
      await clock.advance(0);
      const again = await second.pending;
      expect(again.kind === 'ok' ? again.value : undefined).toBe(token);
      expect(log.filter((entry) => entry === 'fallback')).toHaveLength(2);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] orElse is not called while the aborted op is still stopping',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        let called = 0;
        const guarded = timeout(stoppingOnGate(gate), 10, {
          orElse: () => {
            called += 1;
            return 'fallback';
          },
        });
        const { pending, probe } = await started(guarded, { clock });
        await clock.advance(10);
        await flushAll(TEN_TURNS);
        expect(called).toBe(0);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        expect(await pending).toEqual({ kind: 'ok', value: 'fallback' });
        expect(called).toBe(1);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  // ------------------------------------------------------------------ fallback

  it(
    '[B-Effect-coreconc01-50] orElse returning a plain value replaces the op after the deadline',
    async () => {
      const clock = manualClock();
      const { pending } = await started(
        timeout(delayed(60_000, 'slow'), 10, { orElse: () => undefined }),
        { clock },
      );
      await clock.advance(10);
      expect(await pending).toEqual({ kind: 'ok', value: undefined });
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-47] once the fallback has started, the op cannot win',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const log: string[] = [];
        let sourceSignal: AbortSignal | undefined;
        let fallbackAborted = false;
        const source = op('source')(async (ctx) => {
          sourceSignal = ctx.signal;
          await ctx.sleep(10);
          log.push('source-continued');
          return 'source';
        });
        const fallbackOp = op('fallbackOp')(async (ctx) => {
          ctx.signal.addEventListener(
            'abort',
            () => {
              fallbackAborted = true;
            },
            { once: true },
          );
          await gate.promise;
          return 'fallback';
        });
        const { pending } = await started(timeout(source, 5, { orElse: () => fallbackOp }), {
          clock,
        });
        await clock.advance(5);
        expect(sourceSignal?.aborted).toBe(true);
        expect(log).toEqual([]);
        await clock.advance(10);
        gate.resolve(undefined);
        expect(await pending).toEqual({ kind: 'ok', value: 'fallback' });
        expect(log).toEqual([]);
        expect(fallbackAborted).toBe(false);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-47] orElse returning an op that fails ends in that typed failure',
    async () => {
      const clock = manualClock();
      const { pending } = await started(
        timeout(abortAware(), 10, { orElse: () => failing('fallback-failed') }),
        { clock },
      );
      await clock.advance(10);
      expect(await pending).toEqual({
        kind: 'failure',
        error: 'fallback-failed',
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-48] source and fallback see the caller deps, a provide inside the op does not leak',
    async () => {
      const clock = manualClock();
      const tags: string[] = [];
      const inner = op<{ deps: { tag: string } }>('inner')(async (ctx) => {
        tags.push(ctx.deps.tag);
        await untilAborted(ctx.signal);
      });
      const source = provide(inner, { tag: 'inner' });
      const fallback = op<{ deps: { tag: string } }>('fallback')((ctx) => {
        tags.push(ctx.deps.tag);
        return Promise.resolve('done');
      });
      const guarded = timeout(source, 10, { orElse: () => fallback });
      const whole = op<{ deps: { tag: string } }>('whole')(async (ctx) => {
        const value = await ctx.use(guarded);
        tags.push(`after:${ctx.deps.tag}`);
        return value;
      });
      const pending = early(run(whole, { tag: 'caller' }, { clock }));
      await flushAll();
      await clock.advance(10);
      expect(await pending).toEqual({ kind: 'ok', value: 'done' });
      expect(tags).toEqual(['inner', 'caller', 'after:caller']);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-48] the fallback receives the caller signal and clock',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock(1234);
        const controller = new AbortController();
        let sourceSignal: AbortSignal | undefined;
        let fallbackSignal: AbortSignal | undefined;
        let seenNow: number | undefined;
        const source = op('source')(async (ctx) => {
          sourceSignal = ctx.signal;
          await untilAborted(ctx.signal);
        });
        const fallback = op('fallback')(async (ctx) => {
          fallbackSignal = ctx.signal;
          seenNow = ctx.now();
          await gate.promise;
          return 'done';
        });
        const { pending } = await started(timeout(source, 10, { orElse: () => fallback }), {
          clock,
          signal: controller.signal,
        });
        await clock.advance(10);
        expect(fallbackSignal).toBeDefined();
        expect(fallbackSignal).not.toBe(sourceSignal);
        expect(sourceSignal?.aborted).toBe(true);
        expect(fallbackSignal?.aborted).toBe(false);
        expect(seenNow).toBe(clock.now());
        controller.abort('stop');
        expect(fallbackSignal?.aborted).toBe(true);
        gate.resolve(undefined);
        await pending;
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-49] caller abort while the fallback runs aborts the fallback and ends aborted',
    async () => {
      const clock = manualClock();
      const controller = new AbortController();
      const log: string[] = [];
      let calls = 0;
      const fallback = op('fallback')(async (ctx) => {
        try {
          await untilAborted(ctx.signal);
        } finally {
          log.push('fallback-cleanup');
        }
      });
      const { pending } = await started(
        settle(
          timeout(neverWithLog(log, 'source'), 10, {
            orElse: () => {
              calls += 1;
              return fallback;
            },
          }),
        ),
        { clock, signal: controller.signal },
      );
      await clock.advance(10);
      controller.abort('halt');
      const outer = await pending;
      expect(outer.kind).toBe('ok');
      if (outer.kind !== 'ok') return;
      expect(outer.value).toEqual({ kind: 'aborted', reason: 'halt' });
      expect(log).toContain('fallback-cleanup');
      expect(log.indexOf('source:cleanup')).toBeLessThan(log.indexOf('fallback-cleanup'));
      expect(calls).toBe(1);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-50] orElse that throws is a defect',
    async () => {
      const clock = manualClock();
      const broke = new Error('fallback-broke');
      const { pending } = await started(
        timeout(abortAware(), 10, {
          orElse: () => {
            throw broke;
          },
        }),
        { clock },
      );
      await clock.advance(10);
      const outcome = await pending;
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(broke);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-50] without orElse the source is aborted at the deadline and the result is the TimeoutLimitError failure',
    async () => {
      const clock = manualClock();
      let listenerRuns = 0;
      const source = op('source')(async (ctx) => {
        ctx.signal.addEventListener(
          'abort',
          () => {
            listenerRuns += 1;
          },
          { once: true },
        );
        await untilAborted(ctx.signal);
      });
      const { pending } = await started(timeout(source, 10), { clock });
      await clock.advance(10);
      expectTimeout(await pending, 10);
      expect(listenerRuns).toBe(1);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] orElse is called with no argument and this is undefined',
    async () => {
      const clock = manualClock();
      const seen: { count: number; self: unknown }[] = [];
      function orElseFn(this: unknown, ...args: unknown[]): number {
        seen.push({ count: args.length, self: this });
        return 1;
      }
      const { pending } = await started(timeout(abortAware(), 1, { orElse: orElseFn }), { clock });
      await clock.advance(1);
      await pending;
      expect(seen).toHaveLength(1);
      expect(seen[0]?.count).toBe(0);
      expect(seen[0]?.self).toBeUndefined();
    },
    SPEC_TIMEOUT_MS,
  );

  // ------------------------------------------------------------------ http recipe

  it(
    '[B-HttpClient-coreother02-03] a read that stalls mid-response is cut at the deadline through the op signal',
    async () => {
      const clock = manualClock();
      const seen: { chunk?: string; aborted?: boolean; reason?: unknown } = {};
      const fetchStub = async (signal: AbortSignal): Promise<string> => {
        seen.chunk = 'chunk-1';
        try {
          await untilAborted(signal);
        } catch (thrown) {
          seen.aborted = signal.aborted;
          seen.reason = signal.reason;
          throw thrown;
        }
        return 'unreachable';
      };
      const read = airlock({ classify: (cause) => new NetFailed({ cause }) })((signal) =>
        fetchStub(signal),
      );
      const seenUnhandled = await collectUnhandled(async () => {
        const { pending } = await started(timeout(read, 50), { clock });
        await clock.advance(50);
        const outcome = await pending;
        expectTimeout(outcome, 50);
        const error = outcome.kind === 'failure' ? outcome.error : undefined;
        expect(error).not.toBeInstanceOf(NetFailed);
      });
      expect(seen.chunk).toBe('chunk-1');
      expect(seen.aborted).toBe(true);
      expect(seen.reason).toBeInstanceOf(TimeoutLimitError);
      expect(timeoutMs(seen.reason)).toBe(50);
      expect(seenUnhandled).toEqual([]);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-HttpClient-http01-20] a send that never answers but honours the signal ends as TimeoutLimitError { ms: 5000 } with the fetch signal aborted',
    async () => {
      const clock = manualClock();
      let reached: AbortSignal | undefined;
      const send = airlock({ classify: (cause) => new NetFailed({ cause }) })((signal) => {
        reached = signal;
        return untilAborted(signal);
      });
      const { pending } = await started(settle(timeout(send, 5_000)), {
        clock,
      });
      await clock.advance(5_000);
      const outer = await pending;
      expect(outer.kind).toBe('ok');
      if (outer.kind !== 'ok') return;
      expectTimeout(outer.value, 5_000);
      expect(reached?.aborted).toBe(true);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-HttpClient-http01-20] a send that ignores the signal keeps the result pending until the send answers or fails',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const send = airlock({ classify: (cause) => new NetFailed({ cause }) })(async () => {
          await gate.promise;
          return 'reply';
        });
        const { pending, probe } = await started(timeout(send, 5_000), {
          clock,
        });
        await clock.advance(5_000);
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        expectTimeout(await pending, 5_000);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  // ------------------------------------------------------------------ stack safety

  it('[B-Effect-coreconc01-72] an op that endlessly uses itself runs until the timeout stops it, without stack overflow', async () => {
    const clock = manualClock();
    const log: string[] = [];
    let counter = 0;
    const loop: Op<void> = op('loop')(async (ctx) => {
      counter += 1;
      if (counter % 1000 === 0) {
        // A real macrotask turn: the manual clock cannot serve a sleep(0) here without also moving the deadline.
        await flushAll(1);
      }
      try {
        await ctx.use(loop);
      } finally {
        if (log.length === 0) log.push('loop-stopped');
      }
    });
    const guarded = timeout(loop, 50, {
      orElse: () => {
        log.push('orElse');
        return 'stopped';
      },
    });
    const { pending } = await started(guarded, { clock });
    await flushAll(30);
    expect(counter).toBeGreaterThan(10_000);
    await clock.advance(50);
    expect(await pending).toEqual({ kind: 'ok', value: 'stopped' });
    expect(log).toEqual(['loop-stopped', 'orElse']);
  }, 10_000);

  it('[B-Effect-coreconc01-72] map nested 100 000 levels deep completes', async () => {
    let nested: Op<number> = returning(0);
    for (let level = 0; level < 100_000; level += 1) {
      nested = map(nested, (n) => n + 1);
    }
    // Wrapped in an unlimited timeout so the spec exercises this unit as well; Infinity means no deadline.
    expect(await run(timeout(nested, Infinity))).toEqual({
      kind: 'ok',
      value: 100_000,
    });
  }, 10_000);

  // ------------------------------------------------------------------ invalid and exceptional

  const invalidLimits: readonly number[] = [-1, -0.5, Number.NaN];
  for (const ms of invalidLimits) {
    it(`[B-Effect-coreconc01-46] a negative or NaN limit is a misuse defect: ${String(ms)}`, async () => {
      const clock = manualClock();
      let bodyCalls = 0;
      const body = op('body')(() => {
        bodyCalls += 1;
        return Promise.resolve(1);
      });
      let built: Op<number, TimeoutLimitError> | undefined;
      expect(() => {
        built = timeout(body, ms);
      }).not.toThrow();
      expect(built).toBeDefined();
      const outcome = await run(timeout(body, ms), {}, { clock });
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
      expect(bodyCalls).toBe(0);
      expect(clock.pending()).toBe(0);
    });
  }

  it(
    '[B-Effect-coreconc01-46] Infinity means no deadline',
    async () => {
      const clock = manualClock();
      const { pending } = await started(timeout(delayed(1_000_000, 1), Infinity), { clock });
      expect(clock.pending()).toBe(1);
      await clock.advance(1_000_000);
      expect(await pending).toEqual({ kind: 'ok', value: 1 });
      expect(clock.pending()).toBe(0);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-51] caller abort during the op aborts the op with the caller reason and the run ends aborted with it',
    async () => {
      const clock = manualClock();
      const controller = new AbortController();
      const reasons: unknown[] = [];
      const before = abortListenerCount(controller.signal);
      const { pending } = await started(timeout(watching(60_000, reasons), 1_000), {
        clock,
        signal: controller.signal,
      });
      controller.abort('halt');
      const outcome = await pending;
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe('halt');
      expect(reasons).toEqual(['halt']);
      expect(clock.pending()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(before);
    },
    SPEC_TIMEOUT_MS,
  );

  it('[B-Effect-coreconc01-51] an already aborted caller signal means the op is never started', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    controller.abort('gone');
    let bodyCalls = 0;
    const body = op('body')(() => {
      bodyCalls += 1;
      return Promise.resolve(1);
    });
    const outcome = await run(timeout(body, 100), {}, { clock, signal: controller.signal });
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe('gone');
    expect(bodyCalls).toBe(0);
    expect(clock.pending()).toBe(0);
  });

  it(
    '[B-Effect-coreconc01-51] the deadline waits on the run clock, not on real timers',
    async () => {
      const clock = manualClock();
      const { pending, probe } = await started(timeout(abortAware(), 10), {
        clock,
      });
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 50);
      });
      expect(probe.isDone()).toBe(false);
      await clock.advance(10);
      expectTimeout(await pending, 10);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] TimeoutLimitError error carries the configured ms and a readable message',
    async () => {
      const made = new TimeoutLimitError({ ms: 250 });
      expect(made.name).toBe('TimeoutLimitError');
      expect(made.name).toBe('TimeoutLimitError');
      expect(made.ms).toBe(250);
      expect(made.message).toContain('250');
      expect(made).toBeInstanceOf(Error);
      // The error that timeout itself reports has the same shape.
      const clock = manualClock();
      const { pending } = await started(timeout(abortAware(), 250), { clock });
      await clock.advance(250);
      const outcome = await pending;
      expectTimeout(outcome, 250);
      expect(outcome.kind === 'failure' ? outcome.error : undefined).toEqual(made);
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-45] caller abort while the aborted op is still stopping ends aborted, not TimeoutLimitError',
    async () => {
      await withGate(async (gate) => {
        const clock = manualClock();
        const controller = new AbortController();
        const { pending, probe } = await started(settle(timeout(stoppingOnGate(gate), 10)), {
          clock,
          signal: controller.signal,
        });
        await clock.advance(10);
        controller.abort('halt');
        await flushAll(TEN_TURNS);
        expect(probe.isDone()).toBe(false);
        gate.resolve(undefined);
        const outer = await pending;
        expect(outer.kind).toBe('ok');
        if (outer.kind !== 'ok') return;
        expect(outer.value.kind).toBe('aborted');
        expect(reasonOf(outer.value)).toBe('halt');
        const errors = suppressedOf(outer.value);
        expect(errors).toHaveLength(1);
        expect(errors?.[0]).toBeInstanceOf(TimeoutLimitError);
        expect(timeoutMs(errors?.[0])).toBe(10);
      });
    },
    SPEC_TIMEOUT_MS,
  );

  it(
    '[B-Effect-coreconc01-46] options come last and the deadline is a plain number of milliseconds',
    async () => {
      const clock = manualClock();
      const { pending } = await started(timeout(abortAware(), 100, { orElse: () => 'fallback' }), {
        clock,
      });
      await clock.advance(100);
      expect(await pending).toEqual({ kind: 'ok', value: 'fallback' });
      const target = returning(1);
      typeOnly(() => {
        // @ts-expect-error a duration string is not a number of milliseconds
        timeout(target, '100ms');
        // @ts-expect-error a bare function is not an options object
        timeout(target, 100, () => 1);
      });
    },
    SPEC_TIMEOUT_MS,
  );
});
