# core/clock

Source: T-603 (phase 3 re-plan, wave P3-A). Contract: `Clock.sleep(ms, options?)` with `SleepOptions { signal?: AbortSignal | null }` (DL-25 "signal in options", G8 PC-102 / V-01, CF-07). `core.d.ts` still shows the positional `sleep(ms, signal?)`: pre-propagation, phase 3 wins.
Test support assumed (RED-SPEC): a recording clock (an object implementing `Clock` whose `sleep` pushes its arguments into a list and returns a resolved promise), a manual clock (`advance(ms)`, `setWallTime(ms)`, `pending()` = timers not yet fired or cleared), an abort-listener counter around an `AbortSignal` (counts `addEventListener` minus `removeEventListener` for type "abort"), and a `gate()`.
Notation: "the body" is the async function given to `op()`; `sleep`, `now` and `random` are the members of the body's context object.
Ledger rows B-Clock-coreconc01-01, -02 and B-TestClock-coreconc05-06 predate the `{ signal }` call shape: their statements are kept, the call shape is the phase 3 one (note "ledger pre-propagation").

```gherkin
@core @clock
Feature: core/clock
  As an author of ops and of fake clocks
  I want one `Clock` contract where the signal of a sleep travels inside an options object
  so that every call follows the options-last rule and a clock implementation never has to guess a positional argument.

  # ------------------------------------------------------------ the call shape handed to a clock

  @B-Clock-coreconc01-01 @DL-25 @V-01 @CF-07 @phase3
  Scenario: a custom clock receives sleep(ms, { signal }) with the run's own signal
    Given a recording clock and a controller whose signal is passed to the run
    And a body that awaits sleep(250)
    When the op runs with { clock, signal }
    Then the clock recorded exactly one sleep call
    And its first argument is 250
    And its second argument is an object whose signal is the run's signal (Object.is)
    And the call had exactly two arguments

  @B-Clock-coreconc01-01 @DL-25 @phase3
  Scenario: a run without a signal still hands the clock an options object with a never-aborting signal
    Given a recording clock and a body that awaits sleep(10)
    When the op runs with { clock } and no signal
    Then the clock recorded one call with first argument 10
    And its options object holds a signal whose aborted flag is false
    And that signal is the same object the body sees as its own signal

  @B-TestClock-coreconc05-06 @DL-25 @phase3
  Scenario: sleep(ms, { signal: null }) reaches the clock as "no signal"
    Given a recording clock and a body that awaits sleep(40, { signal: null })
    When the op runs with { clock } and an aborted-later controller's signal
    Then the clock recorded one call with first argument 40
    And the options object it received carries signal undefined (not null, not the run's signal)

  @B-Clock-coreconc01-01 @DL-25 @phase3
  Scenario: an explicit signal in the options replaces the run's signal for that one sleep
    Given a recording clock, the run's signal R and another controller's signal S
    And a body that awaits sleep(5, { signal: S })
    When the op runs with { clock, signal: R }
    Then the clock received the options object whose signal is S (Object.is), not R

  @B-Clock-coreconc01-01 @DL-25 @phase3
  Scenario: now and random do not take part in the options change
    Given a recording clock whose now() returns 1234 and a body returning [now(), random()] with random fixed at 0.5
    When the op runs with { clock, random }
    Then the value is [1234, 0.5]
    And the clock recorded no sleep call

  # ------------------------------------------------------------ cleanup after an abort stays on the clock

  @B-TestClock-coreconc05-06 @DL-25 @upstream:TestClock.test.ts:150 @phase3
  Scenario: cleanup can still wait on the clock after the abort with sleep(ms, { signal: null })
    Given a manual clock and a controller on the run
    And a body that waits on its signal, with "finally { log.push('cleanup started'); await sleep(1000, { signal: null }); log.push('cleanup finished') }"
    When the run has started and the controller aborts with "halt"
    Then the log is ["cleanup started"] and the run has not settled
    And the manual clock has exactly one pending timer of 1000 ms
    When the clock advances by 1000
    Then the log is ["cleanup started", "cleanup finished"]
    And the run settles `{ kind: 'aborted', reason: "halt" }`
    # ledger pre-propagation: the statement says "after advance(1000)", unchanged; only the call shape is new

  @B-TestClock-coreconc05-06 @DL-25 @phase3
  Scenario: a plain sleep(ms) in cleanup rejects at once with the abort reason and registers no timer
    Given the same manual clock, controller and body, but the cleanup calls sleep(1000) without options
    When the controller aborts with "halt"
    Then the cleanup's sleep rejects with "halt" before any clock advance
    And "cleanup finished" is never logged
    And the manual clock has no pending timers

  # ------------------------------------------------------------ the default clock

  @B-Clock-coreconc01-01 @upstream:Clock.test.ts:5
  Scenario: the default clock's now() follows wall time
    Given a body returning now()
    When the op runs with no context between two reads of Date.now()
    Then the value lies between the two reads, inclusive

  @B-Clock-coreconc01-01 @upstream:Clock.test.ts:5
  Scenario: a clock whose wall time jumps forwards and backwards is followed exactly
    Given a manual clock whose wall time is set to 5000, then to 9000, then back to 1000, with a body that reads now() after each change
    Then the readings are 5000, 9000 and 1000
    And BigInt(now()) * 1_000_000n is 1_000_000_000n for the last reading (nanoseconds are derived, there is no second reading)

  @B-Clock-coreconc01-02 @Q-C08-05 @upstream:Clock.test.ts:5
  Scenario: the default monotonic reading never decreases
    Given the default clock object reachable from a run's context
    When monotonic() is read 1000 times in a row
    Then each reading is greater than or equal to the previous one

  @B-Clock-coreconc01-02 @Q-C08-05
  Scenario: the manual clock moves wall time and monotonic time apart
    Given a manual clock with monotonic reading 0 and wall time 1000
    When wall time is set back to 0 without advancing the clock
    Then monotonic() still reads 0
    When the clock advances by 100 ms
    Then monotonic() reads 100 and now() reads 100

  @new @DL-25 @phase3
  Scenario: the default clock's sleep(ms, { signal }) resolves after the delay
    Given the default clock and fake timers (or a real 20 ms delay)
    When sleep(20, { signal }) is called with a live signal and 20 ms pass
    Then the returned promise resolves with undefined
    And the signal has no abort listener left (counter 0)

  @new @DL-25 @phase3
  Scenario: the default clock's sleep rejects with signal.reason on abort and clears its timer
    Given the default clock and a live signal
    When sleep(60_000, { signal }) is pending and the controller aborts with reason R
    Then the promise rejects with R (Object.is) without any time passing
    And no timer of the sleep is left pending
    And the signal has no abort listener left (counter 0)

  @new @DL-25 @phase3
  Scenario: an already aborted signal rejects at once and creates neither timer nor listener
    Given a signal aborted with reason R before the call
    When the default clock's sleep(1000, { signal }) is called
    Then it rejects with R (Object.is)
    And no timer was created and the listener counter was never above 0

  @new @DL-25 @phase3
  Scenario: sleep(ms) with no options or with { signal: undefined } is not abortable
    Given the default clock and fake timers
    When sleep(30) and sleep(30, {}) and sleep(30, { signal: undefined }) are called and 30 ms pass
    Then all three resolve with undefined

  @new @DL-25 @phase3
  Scenario: sleep(0) resolves on the next timer turn and not synchronously
    Given the default clock
    When sleep(0, { signal }) is called with a live signal
    Then the promise is still pending in the same synchronous turn
    And it resolves once the timer turn has run

  # ------------------------------------------------------------ invalid and exceptional

  @new @DL-25 @CF-07 @phase3
  Scenario: a clock whose sleep still takes a positional signal is a type error
    Given an object { now: () => 0, sleep: (ms: number, signal?: AbortSignal) => Promise.resolve() }
    When it is assigned to the type Clock (checked with expect-type)
    Then the assignment is a compile error, because an options object is not an AbortSignal
    And { now: () => 0, sleep: (ms: number, options?: SleepOptions) => Promise.resolve() } is assignable to Clock

  @new @DL-25 @phase3
  Scenario: calling a clock's sleep with a bare AbortSignal as the second argument is a type error
    Given a value clock of type Clock and a signal S
    Then clock.sleep(10, S) is a compile error
    And clock.sleep(10, { signal: S }) and clock.sleep(10, { signal: null }) and clock.sleep(10) compile

  @new @DL-25 @phase3
  Scenario: a clock whose sleep rejects is a defect of the op unless the rejection is the abort reason
    Given a clock whose sleep(ms, options) rejects with the object X = { code: "tick-broke" } while the run is not aborted
    And a body that awaits sleep(5)
    When the op is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical object
    # a clock failure is never a typed failure; Clock has no error channel

  @new @DL-25 @phase3
  Scenario: a throwing clock sleep (synchronous throw) is a defect with the thrown value
    Given a clock whose sleep throws the Error "no timers" synchronously
    When settle(sleeping op) runs with { clock }
    Then the outcome is `{ kind: 'defect', defect: that Error }`
```
