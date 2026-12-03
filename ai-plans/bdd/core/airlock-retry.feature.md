# core/airlock-retry

Source: #740 (owner decision Q89.3, DL-169 amending DL-54; owner decision Q121, DL-201; Q88, DL-168; the written retry contract of `retry()`). Compile-time scenarios live in test/typetest-airlock-retry.ts.
Options: `classify` plus the retry fields of `retry()`: `retryOnError` (a tag, a list of tags, a predicate that may return any thenable, or `false`), `times`, `delay` and `policy`. When `retryOnError` is omitted, a failure is tried again only when it is flagged transient.
Bounds: at most `times` extra tries, 3 when omitted, with or without a policy. When the tries are used up, or the policy returns undefined, the outcome is the last classified failure, as a typed failure.
Wait before extra try n (n = 1, 2, ...): the policy's result, else `delay`, else random() times min(2000, 100 times 2 to the power n - 1). A `retryAfter` hint of 0 or more on the failure makes the wait the larger of the two, rounded up to whole milliseconds. Every wait runs on the run clock.
Abort: an abort during a wait ends the run aborted with the reason, at once. A failure that would be tried again but arrives after an abort ends aborted too, also when no try is left.
Harness: a manual clock, a run random source that returns 0.5 unless a scenario says otherwise, and NamedError classes `ConnectionLost` (`transient` is true), `Refused` (`transient` is false) and `QueryFailed` (no flag). A rejection with the message "refused" classifies to Refused, with "bad" to QueryFailed, any other to ConnectionLost.

```gherkin
@core @airlock @DL-169 @DL-54 @Q89.3 @Q121
Feature: core/airlock-retry
  As an author who wraps a flaky library call
  I want a failure that says it is transient to be tried again, with the retry options of retry()
  so that short outages do not reach the caller, and I can still decide otherwise or switch retry off.

  # ------------------------------------------------------------ default retry

  Scenario: [AR-01] a transient failure is tried again with the default backoff until the tries are used up
    Given airlock({ classify }) and a call that always rejects into ConnectionLost
    When I run it and let the waits pass
    Then the call runs at 0, 50, 150 and 350 ms and never again
    And classify ran 4 times
    And the outcome is a typed failure with the 4th classified object

  Scenario: [AR-02] a retry that succeeds ends ok and classify ran once per failed try
    Given a call that rejects into ConnectionLost twice and then resolves 9
    When I run it and let the waits pass
    Then the outcome is ok with 9, the call ran 3 times and classify ran 2 times

  Scenario Outline: [AR-03] [regression] a failure that is not flagged transient is not tried again
    Given airlock({ classify }) and a call that rejects with the message <message>
    When I run it
    Then the call ran once and the outcome is that typed failure
    Examples: "refused" (Refused), "bad" (QueryFailed)

  Scenario: [AR-04] the named defaults have unit-free names
    When the module src/airlock.ts is read
    Then AIRLOCK_RETRY_TIMES, AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_FACTOR and AIRLOCK_RETRY_MAX_DELAY are 3, 100, 2 and 2000
    And it has no AIRLOCK_RETRY_BASE_MS and no AIRLOCK_RETRY_MAX_DELAY_MS

  # ------------------------------------------------------------ retryOnError

  Scenario: [AR-05] [regression] retryOnError false makes one call and reads no random number
    Given retryOnError false and a call that rejects into ConnectionLost
    When I run it
    Then the call ran once, the outcome is that typed failure and the random source was never read

  Scenario: [AR-06] a predicate decides and receives the classified object
    Given a predicate that records its argument and returns true for QueryFailed
    And a call that rejects into QueryFailed and then resolves 4
    When I run it and let the wait pass
    Then the outcome is ok with 4 after 2 calls
    And the predicate ran once and received exactly the classified object

  Scenario: [AR-07] [regression] a predicate that says no beats the transient flag
    Given a predicate that returns false and a call that rejects into ConnectionLost
    When I run it
    Then the call ran once and the outcome is that typed failure

  Scenario Outline: [AR-08] an answer that arrives later is awaited
    Given a predicate that returns <answer> of true once and then of false
    And a call that always rejects into QueryFailed
    When I run it and let the wait pass
    Then the call ran twice and the outcome is the 2nd typed failure
    Examples: a promise, a thenable that is no promise

  Scenario Outline: [AR-09] a tag or a list of tags picks the failures and replaces the default
    Given retryOnError <tags> and a call that rejects into QueryFailed and then resolves 1
    When I run it and let the wait pass
    Then the outcome is ok with 1 after 2 calls
    And with the same options a call that rejects into ConnectionLost runs once
    Examples: 'QueryFailed', ['QueryFailed', 'Refused']

  # ------------------------------------------------------------ policy fields

  Scenario: [AR-10] times bounds the extra tries
    Given times 1 and a call that always rejects into ConnectionLost
    When I run it and let the waits pass
    Then the call ran twice and the outcome is the 2nd typed failure

  Scenario: [AR-11] [regression] times 0 makes one call and ends with a typed failure
    Given times 0 and a call that rejects into ConnectionLost
    When I run it
    Then the call ran once and the outcome is a typed failure with the classified object

  Scenario: [AR-12] a fixed delay spaces the tries and reads no random number
    Given delay 30, a counting random source and a call that always rejects into ConnectionLost
    When I run it and let the waits pass
    Then the call runs at 0, 30, 60 and 90 ms and the random source was never read

  Scenario: [AR-13] a policy chooses each wait, reads a record of the run and can stop it
    Given a clock whose wall reading is 500, and a policy that records its record and returns attempt times 10 while attempt is below 3, else undefined
    And the wall clock is set back to 100 while the 2nd wait is pending
    And a call that always rejects into ConnectionLost
    When I run it and let the waits pass
    Then the call runs at 0, 10 and 30 ms on the monotonic reading and the outcome is the 3rd typed failure
    And the records have attempt 1, 2 and 3, startedAt 500 each time and elapsed 0, 10 and 30
    And error is the classified object of that try and random() gives the run's value

  Scenario Outline: [AR-14] the count bounds a policy too
    Given a policy that always returns 5, times <times> and a call whose first <failing> tries reject into ConnectionLost, then resolve 7
    When I run it and let the waits pass
    Then the call ran <calls> times and the outcome is <outcome>
    Examples: omitted, all, 4, the 4th typed failure | 2, all, 3, the 3rd typed failure | 6, 5, 6, ok with 7

  Scenario Outline: [AR-15] a retryAfter hint never shortens the wait
    Given <planned> and a failure that carries retryAfter <hint>, followed by a success
    When I run it and let the wait pass
    Then the 2nd call runs at <at> ms
    Examples: default backoff, 70.2, 71 | default backoff, 10, 50 | delay 30, 70.2, 71 | delay 30, 0, 30

  Scenario: [AR-16] a policy result is rounded up and 0 means no wait
    Given a policy that returns 2.1 and then 0, and a call that rejects into ConnectionLost twice and then resolves 1
    When I run it and let the waits pass
    Then the calls run at 0, 3 and 3 ms

  Scenario Outline: [AR-16a] an unusable policy result is a defect, whatever the hint says
    Given a failure that carries retryAfter 40 and a policy that returns <result>
    When I run it
    Then the outcome is a defect, the RangeError "airlock: policy must return milliseconds of 0 or more, or undefined", after one call and with no pending timer
    And a policy that returns undefined for such a failure ends with that typed failure after one call
    Examples: -5, NaN, Infinity

  # ------------------------------------------------------------ invalid input

  Scenario Outline: [AR-17] an invalid times is rejected when the airlock is created
    When I create an airlock with times <times>, alone, with retryOnError false and with a policy
    Then each throws the RangeError "airlock: times must be a count"
    Examples: -1, 1.5, NaN, Infinity, 9007199254740992

  Scenario: [AR-17a] [regression] the largest safe integer is a valid times
    Given times Number.MAX_SAFE_INTEGER and a call that resolves 1
    When I create the airlock and run it
    Then nothing throws and the outcome is ok with 1 after one call

  Scenario Outline: [AR-18] an invalid delay is rejected when the airlock is created
    When I create an airlock with delay <delay>
    Then it throws the RangeError "airlock: delay must be whole milliseconds"
    Examples: -1, 2.5, NaN, Infinity

  Scenario: [AR-18a] delay and policy together are rejected for a caller without types
    Given an options object, built without its type, that holds delay 5 and a policy
    When airlock is called with it
    Then it throws the RangeError "airlock: give delay or policy, not both" and the policy is never asked

  Scenario Outline: [AR-19] a callback of the caller that fails ends the op as a defect
    Given <callback> that fails with k, and a call that rejects into ConnectionLost
    When I run it
    Then the outcome is a defect with k after one call
    Examples: a predicate that throws, a predicate that rejects, a policy that throws

  Scenario: [AR-20] a classify that throws on a later try ends the op as a defect
    Given a classify that makes ConnectionLost the first time and throws k the second time
    When I run it and let the wait pass
    Then the outcome is a defect with k after 2 calls

  # ------------------------------------------------------------ abort and signal

  Scenario: [AR-21] an abort during a wait ends the run aborted with the reason, at once
    Given a call that rejected into ConnectionLost, so a wait is pending
    When I abort the run with a reason
    Then the outcome is aborted with that reason, no timer is left and no further call is made
    And classify ran once

  Scenario: [AR-22] [regression] an abort while the call is pending is not classified
    Given a call that rejects with the reason of its signal once aborted
    When I abort the run while the call is pending
    Then the outcome is aborted with the reason, classify never ran and the call ran once

  Scenario Outline: [AR-23] a transient failure that arrives after an abort is not tried again
    Given <options> and a call that rejects with a plain Error only after the signal is aborted
    When I abort the run and let the call reject
    Then the outcome is aborted with the reason, the call ran once and no timer is left
    Examples: the default options, times 0

  Scenario: [AR-24] an abort while the predicate decides wins over its yes
    Given a predicate that answers true only after the caller aborted
    When the call rejects, I abort the run and then the answer arrives
    Then the outcome is aborted with the reason and the call ran once

  Scenario: [AR-25] a synchronous throw inside the call is tried again, with the run's own signal each time
    Given a call that throws synchronously once and then resolves 4
    When I run it with my own AbortSignal and let the wait pass
    Then the outcome is ok with 4 and both calls received that very signal
```

Unit tests are generated from this BDD description.
