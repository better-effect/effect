# Feature: retry (packages/schedule, src/retry.ts)

`retry(op, options)` re-runs an op. Options: `times`, `delay` or `policy`, `retryIf(value)`, `retryOnError(tag | tags | predicate)`, `onAttempt(info)`. `policy` is a plain function `(info) => ms | stop` (constructors such as `exponential` arrive in T-720), where `info` is `PolicyInfo`: `attempt`, `elapsed`, `startedAt`, `random()`, and `error` or `value`.
Semantics fixed by this feature (phase 3, DL-33 matches Effect; rows are ledger pre-propagation where they say "rejects"):
- `times` or `policy` is required (type error otherwise, Q-RP-04). There is NO default `times` and NO default wait: without `delay` or `policy` no wait is planned, so the next attempt starts at once unless the failure carries a `retryAfter` hint above 0 (DL-33, DV-15, S-schedule-04). `DEFAULT_RETRY_TIMES` and `DEFAULT_RETRY_POLICY` no longer exist.
- Under DL-27 an op never rejects: where older text said "rejects with X" a defect now settles as a defect outcome carrying X (`run` never rejects).
- A failure value carrying a numeric `retryAfter` (ms) makes the next wait at least that long, with or without `delay` or `policy` (DV-16, S-schedule-04); waits are integer milliseconds.
- `retryIf` is evaluated only on successful values; `retryOnError` only on typed failures. Neither is consulted for defects or aborts.
- `times` counts retries after the first attempt.
- When `retryIf` still matches after the last allowed attempt, the retry resolves ok with that last value.
- When a retried typed failure runs out of attempts, the retry resolves with that last failure.
- Waits go through the run's clock and are abortable.
Scenarios that need time use a virtual fake clock unless stated.

@B-Effect-coreconc01-39 @upstream:Effect.test.ts:1944
Scenario: success on the first try runs the op once
  Given an op that succeeds with 7 and counts its runs
  When it is retried with `times: 10000`
  Then the result is ok 7 and the run count is 1

@B-Effect-coreconc01-41 @upstream:Effect.test.ts:2039 @D-s2-02
Scenario: times counts retries, so 3 gives 4 attempts
  Given an op that always fails with a typed failure carrying its attempt number
  When it is retried with `times: 3` and `delay: 0`
  Then the op ran 4 times
  And the result is a failure holding the failure of attempt 4

@s2-only @D-s2-02
Scenario: times zero means a single attempt
  Given an always failing op
  When retried with `times: 0`
  Then it ran once and the result is its failure

@s2-only @D-s2-02
Scenario: invalid times is rejected before running
  When retry is called with `times: -1`, `times: NaN`, and `times: 1.5`
  Then each call throws RangeError synchronously, and the op never ran

@B-Effect-coreconc01-40 @upstream:Effect.test.ts:1953 @D-s2-01
Scenario: a failure predicate decides what to retry, up to the count limit
  Given an op failing with `{ n: 9 }`, `{ n: 8 }` ... `{ n: 0 }` on successive attempts and then succeeding
  When retried with `retryOnError: (e) => e.n > 0` and no `times` but a plain `policy` function `() => 0` (T-720 constructors not needed)
  Then the op ran 10 times and the result is a failure with `n: 0`
  And with `times: 3` added to the same setup the op ran 4 times (whichever limit comes first)
  And the same holds when the predicate returns a Promise of a boolean

@B-Stream-coreconc04-59 @upstream:Stream.test.ts:5634
Scenario: tag filters retry only the named failures and cleanup finishes first
  Given tagged failures SourceDown, Busy and Other
  And an attempt that registers cleanup in a finally block which logs "cleanup n" after one awaited tick, and logs "start n" on entry
  When retried with `retryOnError: 'SourceDown'` and the op fails SourceDown twice then succeeds
  Then the log is start 1, cleanup 1, start 2, cleanup 2, start 3
  And with `retryOnError: ['SourceDown', 'Busy']` a Busy failure is retried too
  And a failure tagged Other resolves at once with that failure after one attempt

@B-Effect-coreconc01-42 @upstream:Effect.test.ts:2064 @phase3 @DL-27
Scenario: a throwing predicate is a defect
  Given an op that fails with a typed failure
  When `retryOnError` throws a new error "predicate boom"
  Then only one attempt ran and the retry settles as a defect outcome carrying that thrown error
  And the same happens when the predicate returns a rejected Promise
  And a throwing `retryIf` on an ok value also settles as a defect with the thrown value after one attempt (@upstream:Effect.test.ts:2093)

@B-Effect-coreconc01-38 @upstream:Effect.test.ts:1932 @D-04 @phase3 @DL-27
Scenario: defects are never retried
  Given an op whose body throws the error "kaboom"
  When retried with `times: 5`
  Then it ran once and the retry settles as a defect outcome carrying that same error
  And a typed failure whose cleanup throws is also not retried; the outcome is a defect with the thrown cleanup error and the typed failure in `errors`

@B-Schedule-coreconc03-04 @upstream:Schedule.test.ts:423 @DL-33 @CF-18
Scenario: one retry with a fixed delay waits exactly that delay
  Given a virtual fake clock and an always failing op counting runs
  When retried with `times: 1, delay: 1000` and started
  Then after the first attempt the run count is 1 and one sleeper is pending at 1000
  And after `advance(999)` the count is still 1
  And after `advance(1)` the count is 2, the retry has resolved with the failure, and `clock.pending` is empty

@B-Schedule-coreconc03-02 @upstream:Schedule.test.ts:106 @D-s2-03
Scenario: [regression] policy and onAttempt receive a full decision record
  Given a virtual clock, a policy `(i) => 250` recording records, and an `onAttempt` recording records
  And an op that fails with failure F1 then F2 then F3
  When retried with `times: 2` and that policy
  Then the policy was called exactly twice: first with attempt 1, elapsed 0, error F1; then attempt 2, elapsed 250, error F2
  And each record has a `random` function that is the run's random source
  And records for `retryIf` decisions carry `value` instead of `error`
  And onAttempt sees the same records in the same order

@D-52 @S-schedule-03
Scenario: startedAt is the clock reading when the first run starts and does not move
  Given a virtual clock at 5000, `times: 2`, a recording policy that returns 250, and an op whose first run waits for a gate before it fails while later runs fail at once
  When the clock advances by 40 during the first run, the gate opens, and the clock advances by 250 twice
  Then the policy saw attempt, elapsed and startedAt as 1, 40, 5000 and then 2, 290, 5000

@EA-11
Scenario: [regression] each record retry builds has the failure or the value, never both
  Given a recording policy
  When retry decides after a typed failure, and when it decides after a `retryIf` value
  Then the first record has an `error` key and no `value` key, and the second has a `value` key and no `error` key

@DL-27
Scenario: [regression] a throwing policy is a defect after one run
  Given a policy that throws `new Error('policy broke')` on its first call, `times: 3` and a recording `onAttempt`
  When the retry runs
  Then the op ran once, `onAttempt` saw one record, and the outcome is a defect carrying that error

@B-Schedule-coreconc03-06 @upstream:Schedule.test.ts:459 @D-s2-02
Scenario: [regression] count limit and elapsed limit, whichever first, inclusive
  Given a virtual clock and an always failing op
  When retried with `times: 2` and `delay: 0`, the op ran 3 times
  And with a plain `policy` function that returns 500 while `info.elapsed <= 1000` and stops after, the decision at elapsed 1000 still waits and the one at 1001 stops
  And with `times: 1` plus a policy function returning 10 that stops after 3600000 elapsed, the op ran 2 times
  And with a `policy` but no `times` there is no count limit (30 attempts allowed by a policy that stops at attempt 30)

@phase3 @DL-33 @DV-15 @Q-RP-04 @CF-12
Scenario: no default times and no default wait (supersedes the PT-20 jittered default)
  Given a virtual fake clock and an always failing op counting runs
  Then `retry(op, {})` and `retry(op)` do not compile (type test): `times` or `policy` is required
  And `retry(op, { retryOnError: 'X' })` without `times` or `policy` does not compile either
  And the constants DEFAULT_RETRY_TIMES and DEFAULT_RETRY_POLICY are not exported

@phase3 @DL-33 @DV-15 @B-Effect-coreconc01-41
Scenario: times counts extra tries and no time passes between them
  Given a virtual fake clock at 0 and an op that fails with F1, then F2, then succeeds with 9, counting runs
  When retried with `times: 2` and no `delay` or `policy`
  Then the op ran 3 times, the result is ok 9, and the clock still reads 0 with `clock.pending` empty

@phase3 @new
Scenario: a retry that succeeds early does not use the rest of the budget
  Given an op that fails once then succeeds
  When retried with `times: 5`
  Then the op ran 2 times and the result is ok

@phase3 @new
Scenario: a delay waits on the run clock before each retry
  Given a virtual fake clock and an op that fails 3 times counting runs
  When retried with `times: 2, delay: 250` and started
  Then after the first run one sleeper is pending at 250 and the count is 1
  And after `advance(250)` the count is 2 and a sleeper is pending at 500
  And after another `advance(250)` the count is 3 and the result is the failure of attempt 3

@phase3 @DV-16 @new
Scenario: a failure carrying retryAfter sets the next wait
  Given a virtual fake clock and an op that fails with `{ name: 'Throttled', retryAfter: 1200 }` then succeeds
  When retried with `times: 1, delay: 250` and started
  Then one sleeper is pending at 1200 (not 250), the op has run once, and after `advance(1199)` it still has
  And after `advance(1)` the op ran twice and the result is ok
  And a failure carrying `retryAfter: 1200.2` waits 1201 ms (rounded up to an integer)
  And a failure with a non-numeric, negative or NaN `retryAfter` is ignored and the configured delay applies
  And without `delay` or `policy` a `retryAfter` of 1200 is waited, and the op has run once while that wait is pending

@phase3 @DV-16 @new
Scenario: a policy's wait gives way to a longer retryAfter
  Given a policy function `() => 100` and an op that fails with `retryAfter: 700` then with no `retryAfter` then succeeds
  When retried with `times: 2` and that policy on a virtual clock
  Then the first wait is 700 and the second wait is 100

@phase3 @DL-33 @QS-20 @new
Scenario: every attempt runs a fresh body
  Given an op whose body creates a local counter at its start, increments it once, and fails with the counter value
  When retried with `times: 2`
  Then the 3 failures carried the value 1 each time, and the last failure is the result (state of a failed attempt is never reused)

@phase3 @new
Scenario: the last ok value when retryIf still matches
  Given an op returning `{ ready: false }` every time
  When retried with `times: 2` and `retryIf: (v) => !v.ready`
  Then the op ran 3 times and the result is ok with the third `{ ready: false }`

@phase3 @DL-33 @DV-15 @new
Scenario: invalid delay and options are rejected before running
  When retry is called with `delay: -1`, `delay: NaN`, or `delay: 1.5` together with `times: 1`
  Then each call throws RangeError synchronously (a fractional delay is not accepted; waits are integer ms) and the op never ran
  And `times: Infinity` is rejected, while a `policy` without `times` is accepted

@phase3 @new
Scenario: an aborted attempt is not retried
  Given an op that ends aborted on its first attempt
  When retried with `times: 3`
  Then it ran once and the result is the aborted outcome

@pr55 @R3-B-01
Scenario: retry on an outcome value (PR 55 router delivery)
  Given an attempt op returning `{ status: 502, retryable: true }` then `{ status: 200, retryable: false }`
  When retried with `times: 1, delay: 250, retryIf: (o) => o.retryable`
  Then there were 2 sends and the result is ok `{ status: 200, retryable: false }`
  And when both outcomes are retryable there were 2 sends and the result is ok with the second (last) value
  And the error type of the retry is the attempt's own error type (nothing added)

@pr55 @CF-18
Scenario: the time budget is checked inside the attempt
  Given a virtual clock starting at 0 and a deadline of 400
  And an attempt that reads the clock at its start, returns the non-retryable outcome `{ status: 0, error: 'budget' }` without sending when the deadline minus now is under 250, otherwise sends and returns a retryable outcome
  When retried with `times: 1, delay: 250, retryIf: (o) => o.retryable`
  Then the first attempt at time 0 sends and is retryable
  And after `advance(250)` the second attempt sees 150 ms left, does not send, and the retry resolves ok with the budget outcome
  And the send was called once in total

@pr55
Scenario: real sleep with a pinned wall clock
  Given `fakeClock({ now: NOW, sleep: 'real' })`
  When the same two-outcome retry (delay 250) runs
  Then the real time between the two sends measured with `performance.now()` is at least 250 ms
  And the clock reading inside both attempts equals NOW

@s2-only @phase3 @DL-27
Scenario: abort while waiting between attempts
  Given a virtual clock, an always failing op, retry with `delay: 1000`, and a caller signal
  When the signal aborts while the retry is sleeping
  Then the retry settles as an aborted outcome with the signal's reason promptly, `clock.pending` is empty, and no further attempt started

@B-Channel-coreconc01-01 @upstream:Channel.test.ts:28
Scenario: long retry runs stay linear in cost
  Given a spy counting add and remove calls on the caller's abort signal
  And an op that fails 2000 times then succeeds
  When retried with `times: 2000, delay: 0`
  Then adds minus removes on the caller's signal is 0 after the run
  And the run completes without a stack overflow

@s2-only
Scenario: typing of retry
  Then `retry(op)` has the same value, error and deps types as `op`
  And `retryOnError: 'X'` where X is not a tag of the op's error type does not compile (type test)

@pr55 @phase3 @DL-33 @B-Effect-coreconc01-38
Scenario: router delivery retries only the retryable failure once with a 250 ms wait
  Given a virtual fake clock, a send op that fails with tag `RetryableOutcome` then succeeds, and a send op that fails with tag `PermanentOutcome`
  When each is retried with `times: 1, delay: 250, retryOnError: 'RetryableOutcome'`
  Then the first ran twice with one sleeper pending at 250 between the runs and the result is ok
  And the second ran once, no sleeper was registered, and the result is the `PermanentOutcome` failure
  And when `RetryableOutcome` repeats, the second failure is the result after exactly 2 runs
