# Feature: repeat (packages/schedule, src/repeat.ts)

`repeat(op, { times?, delay?, policy? })` runs the op once, then again while the limit or policy allows, and resolves with the value of the last run.
The first typed failure ends it with that failure. With no options it repeats until aborted.
The record handed to a policy carries `value` (never `error`) and `attempt` equal to the decision number.
Between two runs with zero wait, one real macrotask is yielded so timers and aborts are not starved (D-s2-05).
Value predicates (until/while) are out of scope.

@B-Effect-coreconc01-34 @upstream:Effect.test.ts:1765
Scenario: times 2 gives three runs and the last value
  Given an op returning its run number
  When repeated with `times: 2`
  Then it ran 3 times and the result is ok 3
  And after the result nothing runs again, even after ticking a virtual clock by an hour

@B-Schedule-coreconc03-05 @upstream:Schedule.test.ts:433
Scenario: times 1 gives two runs with no delay
  Given a virtual clock and an op returning its run number
  When repeated with `times: 1`
  Then it resolves ok 2 without any tick and `clock.pending` was never non-empty

@B-Effect-coreconc01-35 @upstream:Effect.test.ts:1790
Scenario: the first failure ends the repetition, and orElse can replace it
  Given an op that is ok on runs 1 and 2 and fails with "stop" on run 3
  When repeated with `times: 10`
  Then it ran 3 times and the result is the failure "stop"
  And wrapped in core `orElse(repeat(op, { times: 10 }), () => -1)` the result is ok -1

@B-Schedule-coreconc03-08 @upstream:Schedule.test.ts:554
Scenario: the delay is measured from the end of the previous run
  Given a virtual clock and an op that records `now()` at its start and itself sleeps 200 ms
  When repeated with `delay: 1000, times: 2`
  Then the recorded starts are 0, 1200 and 2400

@B-Effect-coreconc01-36 @upstream:Effect.test.ts:1803 @D-s2-05 @D-11
Scenario: an instant loop lets timers fire
  Given a virtual clock and an op doing nothing
  When `timeout(repeat(op, {}), 50, { orElse: () => undefined })` is started and the clock ticks 50
  Then the result settles ok undefined
  And the number of loop runs is finite and greater than 1

@B-Effect-coreconc01-57 @upstream:Effect.test.ts:2663
Scenario: aborting an instant loop settles promptly
  Given `repeat(instantOp, {})` running with a caller signal
  When the signal aborts with reason R
  Then the repeat rejects with R within one macrotask turn
  And the run count stops growing afterwards

@B-Resource-coreother04-02 @upstream:Resource.test.ts:32 @D-s2-21
Scenario: scheduled refresh recipe with a stub refresh
  Given a virtual clock, a source value "v1" and a stub `refresh()` that copies the source into a cache and counts calls
  And inside a core `scope` a spawned task running `repeat(fromPromise(() => refresh(), toErr), { delay: 4 })`
  When the source is changed to "v2" at time 0 and the clock ticks 5
  Then the cache holds "v2"

@B-Resource-coreother04-04 @upstream:Resource.test.ts:46
Scenario: first run is immediate, later runs every delay
  Given a virtual clock and the stub refresh repeated with `delay: 3600000`
  When started
  Then the count is 1 right away, still 1 after 30 minutes, and 2 after 61 minutes

@B-Resource-coreother04-05 @upstream:Resource.test.ts:63
Scenario: a finite refresh repetition stops
  Given the stub refresh repeated with `times: 2, delay: 10` on a virtual clock
  When the clock ticks 10, 10, 10 and then 1000
  Then the count is 3 and further ticks change nothing

@s2-only @D-s2-02
Scenario: invalid options and an immediate policy stop
  When repeat is called with `times: -1`, `times: 2.5`, `delay: NaN`, or `delay: -5`
  Then each call throws RangeError before running
  And with `policy: () => undefined` the op ran exactly once and the result is its value

@s2-only
Scenario: a defect ends the repetition
  Given an op that returns ok on run 1 and throws "kaboom" on run 2
  When repeated with `times: 5`
  Then the repeat rejects with "kaboom", the op ran twice, and nothing is swallowed
