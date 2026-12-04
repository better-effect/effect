@schedule @retry @S-schedule-04 @DV-16 @DL-33
Feature: retry waits the larger of the Retry-After hint and the planned wait (S-schedule-04)
  As a caller of a service that says when to come back
  I want the hint of a failure to make the next wait longer and never shorter
  so that a retry neither ignores the service nor comes sooner than the spacing I asked for.
  The planned wait is the result of the policy, or the delay, or 0 when neither is given. A policy that
  returns undefined stops the retry, whatever the hint says. The hint is the retryAfter field of a typed
  failure, in milliseconds, a finite number of 0 or more, rounded up; anything else is no hint. The wait
  is the larger of the rounded planned wait and the hint, and a wait of 0 starts the next run at once.
  The behaviour comes from our own spec (ST-46), so no scenario has an upstream tag.

  Background:
    Given a fake clock and an AbortController
    And a retry is started with run, with that clock and the signal of that controller
    And after one flush of the queued tasks each case reads the pending sleeps of the clock and how often
    the op ran
    And unless a scenario says otherwise, the op fails once with the name "Throttled" and a retryAfter
    hint, then succeeds, and times is 1

  @valid
  Scenario: [RA-01] a hint shorter than the delay does not shorten the wait
    Given a delay of 250
    When the hint is 100, 0 or 100.2
    Then the first wait is 250 each time

  @valid
  Scenario: [RA-02] the larger of the policy result and the hint is waited
    Given a policy that returns 120.3 and a hint of 60
    Then the first wait is 121
    Given a policy that returns 100 and a hint of 700
    Then the first wait is 700

  @valid
  Scenario: [RA-03] the hint is waited when neither a delay nor a policy is given
    Given a hint of 1200
    Then one sleep of 1200 is pending and the op ran once
    When 1199 milliseconds pass
    Then the op still ran once
    When 1 more millisecond passes
    Then the op ran twice and the outcome is ok
    And a hint of 1200.2 gives a first wait of 1201

  @invalid
  Scenario: [RA-04] [regression] a hint that is not a finite number of 0 or more is ignored
    Given neither a delay nor a policy
    When the hint is the text "soon", -5, NaN or Infinity
    Then no sleep is pending and the op ran twice

  @exceptional
  Scenario: [RA-05] [regression] a policy that stops is not overruled by a hint
    Given a policy that returns undefined and a hint of 700
    Then no sleep is pending, the op ran once and the outcome is that failure

  @invalid
  Scenario: [RA-06] [regression] a value is never read as a hint
    Given an op that succeeds with a value whose retryAfter is 900, a retryIf that asks once for another
    run, and a delay of 250
    Then the first wait is 250

  @exceptional
  Scenario: [RA-07] the wait for a hint can be aborted
    Given an op that always fails with a hint of 1200, and neither a delay nor a policy
    Then one sleep of 1200 is pending
    When the signal of the caller aborts with "halt"
    Then the outcome is aborted with the reason "halt", no sleep is pending and the op ran once
