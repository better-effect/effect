# core/clock-long-wait

Source: #927. Contract: the default clock waits a duration above the limit of one host timer in full (S-core-30, S-core-44, PC-042); `Infinity` waits until the signal aborts; 0, negative numbers and `NaN` reach the host as given (DL-66).
Test support: a spec-local host that records every `setTimeout` without scheduling it and puts its own reading on `performance.now`; the abort-listener counter of `packages/core/test/support/listeners.ts`.

```gherkin
@core @clock
Feature: core/clock-long-wait
  As an author of ops that run on the default clock
  I want a wait above the limit of one host timer to last as long as I asked
  so that a long delay, deadline or Retry-After hint never ends after a few milliseconds.

  Notation: L is 2147483647, the longest delay one host timer holds.
  The host timers and the monotonic reading (`performance.now`) are replaced by ones the spec controls.
  A timer fires on time when the reading has advanced by exactly its delay. "At elapsed x" means the reading is x ms after the start of the wait.
  No `@B-` tag applies, because no ledger row covers a wait above the limit.

  # ------------------------------------------------------------ parts of a long wait

  @S-core-30 @PC-042
  Scenario: [LW-01] a wait one millisecond above the limit takes two timers
    Given a body that sleeps L + 1 on the default clock
    When the first host timer, of L, fires on time
    Then the sleep is still pending and one timer of 1 is armed
    When that timer fires on time
    Then the sleep resolves and no timer is left

  @S-core-30 @PC-042
  Scenario: [LW-02] the parts of a long wait run one after the other
    Given a sleep of 2 × L + 5 with timers on time
    Then the timers armed are L, L and 5, and never two are live at once
    And a sleep of L + 0.5 arms L and then 1

  @PC-042
  Scenario: [LW-03] [regression] a wait of exactly the limit takes one timer
    Given a sleep of L
    Then one timer of L is armed, and the sleep resolves when it fires

  @DL-66
  Scenario: [LW-04] [regression] a short, zero, negative or not-a-number wait reaches the host as given
    Given a sleep of 0, of -5, of NaN or of 250
    Then exactly one timer is armed with that value, and the sleep resolves when it fires

  @S-core-44 @PC-042
  Scenario: [LW-05] a wait without a reachable end lasts until its signal aborts
    Given a sleep of Infinity, or of Number.MAX_VALUE, on a run with a signal
    And the abort listeners of the signal are counted while the first timer is live
    When three timers have fired on time
    Then the sleep is still pending and every armed timer was L
    And after each of them the signal holds as many abort listeners as at the first count
    When the signal aborts
    Then the run ends aborted with the reason, the live timer is cleared and no abort listener stays on the signal

  @S-core-44
  Scenario: [LW-06] an abort during a later part ends the wait
    Given a sleep of 2 × L + 5 on a run with a signal
    And the abort listeners of the signal are counted while the first timer is live
    When the first timer has fired on time
    Then the signal holds as many abort listeners as at the first count
    When the signal aborts
    Then the run ends aborted with the reason and the second timer is cleared
    And no further timer is armed and no abort listener stays on the signal

  @PC-042
  Scenario: [LW-07] [regression] a long wait on an aborted signal arms no timer
    Given a signal that is already aborted
    When a body sleeps L + 1 with that signal
    Then the sleep rejects with the reason and no timer is armed

  @S-core-44
  Scenario: [LW-08] a deadline above the limit is not reached by the first timer
    Given timeout(op, L + 10) over an op that waits for its signal
    When the first timer, of L, fires on time
    Then the op is not aborted and a timer of 10 is armed
    When that timer fires on time
    Then the run ends with TimeoutLimitError

  # ------------------------------------------------------------ the monotonic reading

  @S-core-30 @S-core-44
  Scenario: [LW-09] a late timer ends a wait whose end has passed
    Given a sleep of L + 10
    When the first timer fires at elapsed L + 60000
    Then the sleep resolves and the only timer armed was one of L

  @S-core-30
  Scenario: [LW-09] a late timer orders only what is left
    Given a sleep of 2 × L
    When the first timer fires at elapsed L + 100
    Then the sleep is still pending and the second timer is L - 100
    And the sleep resolves when that timer fires on time

  @S-core-44
  Scenario: [LW-09] a late timer ends a deadline that has passed
    Given timeout(op, L + 10) over an op that waits for its signal
    When the first timer fires at elapsed L + 60000
    Then the run ends with TimeoutLimitError and the only timer armed was one of L

  @S-core-30
  Scenario: [LW-10] an early timer does not end the wait early
    Given a sleep of L + 1
    When the first timer fires at elapsed L - 0.5
    Then the sleep is still pending and the second timer is 2

  @S-core-30 @PC-042
  Scenario Outline: [LW-11] the rest of a long wait is exact in whole milliseconds
    Then restOfWait(<ms>, <elapsed>) is <result>

    Examples:
      | ms               | elapsed   | result                           |
      | L + 0.5          | 0         | BigInt(L) + 1n                   |
      | L + 1            | L - 0.5   | 2n                               |
      | L + 10           | L + 60000 | -59990n                          |
      | 2 ** 54          | L         | 2n ** 54n - BigInt(L)            |
      | Number.MAX_VALUE | L         | BigInt(Number.MAX_VALUE) - BigInt(L) |
```

Unit tests are generated from this BDD description.
