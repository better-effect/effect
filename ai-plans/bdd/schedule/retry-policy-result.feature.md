@schedule @retry @S-schedule-04 @DL-27
Feature: retry ends with a RangeError defect when a policy returns a negative, NaN or infinite wait (S-schedule-04)
  As an author of a retry policy
  I want a result that cannot be a wait to end the retry with a defect that says so
  so that a broken policy neither retries without a pause nor waits forever.
  The behaviour comes from our own spec (ST-46), so no scenario has an upstream tag.

  Background:
    Given a fake clock and an AbortController
    And a retry of the target op is started with run, with that clock and the signal of that controller
    And after one flush of the queued tasks each case reads the pending sleeps of the clock, whether the
    run has settled and how often the target ran
    And every case aborts its controllers when it ends
    And "the invalid-result defect" means: the outcome has the kind "defect", its defect is a RangeError
    and its message is exactly "retry needs a policy result of 0 or more milliseconds, or undefined to stop"

  @invalid
  Scenario: [PR-01] a negative policy result is the invalid-result defect after one run
    Given an op that always fails, times 3, a policy that returns -1 and a recording onAttempt
    Then the run has settled, no sleep is pending, the op ran once and onAttempt saw one record
    And the outcome is the invalid-result defect
    And the same holds for a policy that returns -0.5

  @invalid
  Scenario: [PR-02] a NaN policy result is the invalid-result defect after one run
    Given an op that always fails, times 3, a policy that returns NaN and a recording onAttempt
    Then the run has settled, no sleep is pending, the op ran once and onAttempt saw one record
    And the outcome is the invalid-result defect

  @invalid
  Scenario: [PR-03] an infinite policy result is the invalid-result defect and starts no sleep
    Given an op that always fails, times 3, a policy that returns Infinity and a recording onAttempt
    Then the run has settled, no sleep is pending, the op ran once and onAttempt saw one record
    And the outcome is the invalid-result defect
    And the same holds for a policy that returns -Infinity

  @exceptional
  Scenario: [PR-04] a retryAfter hint does not rescue an invalid policy result
    Given an op that fails once with the name "Throttled" and retryAfter 700, times 1 and a policy that returns NaN
    Then the run has settled, no sleep of 700 or any other is pending and the op ran once
    And the outcome is the invalid-result defect

  @invalid
  Scenario: [PR-05] the policy result is checked after a successful run too
    Given an op that succeeds, times 1, a retryIf that always asks again and a policy that returns -1
    Then the run has settled, no sleep is pending and the op ran once
    And the outcome is the invalid-result defect

  @valid
  Scenario: [PR-06] [regression] zero, a fraction and undefined keep their behaviour
    Given an op that fails twice and then succeeds, and times 2
    When the policy returns 0
    Then the op runs three times, no sleep is pending and the outcome is ok
    And the same holds for a policy that returns -0
    When the policy returns 12.3
    Then after the first run exactly one sleep of 13 is pending
    When the policy returns undefined
    Then the op ran once and the outcome is the first failure
