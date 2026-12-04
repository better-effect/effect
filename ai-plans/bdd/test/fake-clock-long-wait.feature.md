# Feature: fakeClock long wait (packages/test, src/fake-clock.ts)

@test @clock @EA-06
Feature: test/fake-clock-long-wait
  As an author of ops tested on `fakeClock({ sleep: 'real' })`
  I want a wait above the limit of one host timer to last as long as I asked
  So that a long delay or deadline in a test never ends after a few milliseconds.

  Source: #934. The real mode of the fake clock waits as the default clock does since #927 (EA-06, PC-042).
  Notation: L is 2147483647, the longest delay one host timer holds.
  "A real-mode clock" is `fakeClock({ now: 7, sleep: 'real' })`.
  The host timers and the monotonic reading (`performance.now`) are replaced by ones the spec controls.
  A timer fires on time when the reading has advanced by exactly its delay. "At elapsed x" means the reading is x ms after the start of the case.
  No `@B-` tag applies, because no ledger row covers a wait above the limit.

  # ------------------------------------------------------------ parts of a long wait

  @PC-029 @PC-042
  Scenario: [FW-01] a real wait one millisecond above the limit takes two timers
    Given a sleep of L + 1 on a real-mode clock
    When the first host timer, of L, fires on time
    Then the sleep is still pending and one timer of 1 is armed
    And `now()` is still 7 and `pending` is empty
    When that timer fires on time
    Then the sleep resolves and no timer is left

  @PC-042
  Scenario: [FW-02] the parts of a long wait run one after the other
    Given a sleep of 2 × L + 5 on a real-mode clock, with timers on time
    Then the timers armed are L, L and 5, and never two are live at once
    And a sleep of L + 0.5 arms L and then 1

  @PC-042
  Scenario: [FW-03] [regression] a wait of exactly the limit takes one timer
    Given a sleep of L on a real-mode clock
    Then one timer of L is armed, and the sleep resolves when it fires

  @DL-66
  Scenario: [FW-04] [regression] a short, zero, negative or not-a-number wait takes one timer
    Given a sleep of 250, of 0, of -5 or of NaN on a real-mode clock, as owner decision Q5b (#269) treats them
    Then exactly one timer is armed, of 250, 0, 0 and 0 in that order
    And the sleep resolves when it fires

  # ------------------------------------------------------------ the abort signal

  @PC-010 @PC-042
  Scenario: [FW-05] a wait without a reachable end lasts until its signal aborts
    Given a sleep of Infinity, or of Number.MAX_VALUE, on a real-mode clock with a signal
    And the abort listeners of the signal are counted while the first timer is live
    When three timers have fired on time
    Then the sleep is still pending and every armed timer was L
    And after each of them the signal holds as many abort listeners as at the first count, which is at least one
    When the signal aborts
    Then the sleep rejects with the reason, the live timer is cleared and no abort listener stays on the signal

  @PC-010
  Scenario: [FW-06] an abort during a later part ends the wait
    Given a sleep of 2 × L + 5 on a real-mode clock with a signal
    When the first timer has fired on time and the signal aborts
    Then the sleep rejects with the reason and the second timer is cleared
    And no further timer is armed and no abort listener stays on the signal

  @PC-010 @DL-25
  Scenario: [FW-07] [regression] a long wait on an aborted signal arms no timer
    Given a signal that is already aborted
    When a sleep of L + 1 on a real-mode clock gets that signal
    Then it rejects with the reason and no timer is armed

  # ------------------------------------------------------------ the monotonic reading

  @PC-029
  Scenario: [FW-08] a late timer ends a wait whose end has passed
    Given a sleep of L + 10 on a real-mode clock
    When the first timer fires at elapsed L + 60000
    Then the sleep resolves and the only timer armed was one of L

  @PC-029
  Scenario: [FW-09] a late timer orders only what is left
    Given a sleep of 2 × L on a real-mode clock
    When the first timer fires at elapsed L + 100
    Then the sleep is still pending and the second timer is L - 100
    And the sleep resolves when that timer fires on time

  @PC-029
  Scenario: [FW-10] an early timer does not end the wait early
    Given a sleep of L + 1 on a real-mode clock
    When the first timer fires at elapsed L - 0.5
    Then the sleep is still pending and the second timer is 2

  # ------------------------------------------------------------ through a run, and the virtual mode

  @EA-06
  Scenario: [FW-11] a deadline above the limit on a real-mode clock is not reached by the first timer
    Given `timeout(op, L + 10)` over an op that waits for its signal, run with a real-mode clock as the clock of the run
    When the first timer, of L, fires on time
    Then the op is not aborted and a timer of 10 is armed
    When that timer fires on time
    Then the run ends with TimeoutLimitError

  @DL-66
  Scenario: [FW-12] [regression] a virtual wait above the limit arms no host timer
    Given a sleep of L + 1 on `fakeClock({ now: 7 })`
    Then no host timer is armed, `pending` holds L + 8 and the sleep is still pending
