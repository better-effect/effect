# Feature: Delay policies (packages/schedule, src/policies.ts)

A policy is a plain function from a decision record to a wait in milliseconds, or `undefined` meaning "stop".
The decision record has the shape `{ attempt, elapsed, error?, value?, random() }`: `attempt` counts decisions from 1,
`elapsed` is milliseconds on the run's clock, `random()` is the run's random source.
Policies are pure apart from `random()`, so every scenario below calls them with hand-built records; no clock is involved.
A policy that throws is not covered here: the consumers (retry, repeat) turn a throw into a defect.

Background:
  Given a helper `info(attempt, elapsed, random)` that builds a decision record with those fields

@s2-only @D-s2-03
Scenario: fixed returns the same wait for every decision
  Given the policy `fixed(250)`
  When it is called with attempt 1, attempt 2 and attempt 10
  Then each call returns 250

@s2-only @D-21
Scenario: fixed rejects waits that are not usable
  When `fixed(-1)`, `fixed(NaN)`, `fixed(Infinity)` are constructed
  Then each throws a RangeError at construction time
  And `fixed(0)` is accepted and returns 0

@s2-only
Scenario: exponential grows by the factor and stops growing at the cap
  Given `exponential({ base: 100, factor: 2, max: 1000 })` without jitter
  When it is called for attempts 1 to 6
  Then the waits are 100, 200, 400, 800, 1000, 1000

@s2-only
Scenario: exponential rejects nonsensical parameters
  When exponential is constructed with base 0, with base -5, with factor 0.5, or with max 50 and base 100
  Then each construction throws a RangeError

@B-Schedule-coreconc03-07 @upstream:Schedule.test.ts:530 @D-s2-04 @D-09
Scenario: jitter keeps the wait inside the band and draws only from the record's random
  Given `jitter(fixed(1000))` with the default band
  And a seeded random sequence 0, 0.1, 0.2 ... repeated for 20 draws
  When the policy is called 20 times with that random
  Then every wait is between 800 and 1200 inclusive
  And a second run with the same random sequence produces the identical 20 waits
  And random 0 gives 800 and random 1 gives 1200

@B-Schedule-coreconc03-07 @upstream:Schedule.test.ts:541
Scenario: jitter never converts between stop and wait, and validates its band
  Given `jitter(inner)` where inner returns 300 for attempt 1 and undefined for attempt 2
  When called for attempt 1 and attempt 2
  Then attempt 1 yields a number and attempt 2 yields undefined
  And `jitter(fixed(10), { band: -0.1 })` and `{ band: 1.5 }` and `{ band: NaN }` throw RangeError
  And `{ band: 0 }` returns exactly the inner wait

@s2-only @D-s2-04
Scenario: the jitter flag on exponential is the same as wrapping with the default band
  Given `exponential({ base: 100, factor: 2, max: 10000, jitter: true })`
  And `jitter(exponential({ base: 100, factor: 2, max: 10000 }), { band: DEFAULT_JITTER_BAND })`
  When both are called for attempts 1 to 8 with the same random sequence
  Then both return identical waits

@B-Schedule-coreconc03-01 @upstream:Schedule.test.ts:8
Scenario: maxElapsed lets the inner wait through up to an inclusive limit
  Given `maxElapsed(fixed(100), 1000)`
  When called with elapsed 0, elapsed 1000 and elapsed 1001
  Then the results are 100, 100 and undefined

@B-Schedule-coreconc03-01
Scenario: maxElapsed keeps an inner stop
  Given `maxElapsed(inner, 1000)` where inner returns undefined at attempt 3
  When called with attempt 3 and elapsed 0
  Then the result is undefined
  And `maxElapsed(fixed(1), -1)` throws RangeError at construction

@s2-only @D-s2-04
Scenario: the default retry policy is exponential with jitter built from named constants
  Given the constants DEFAULT_RETRY_BASE_MS = 100, DEFAULT_RETRY_FACTOR = 2, DEFAULT_RETRY_MAX_MS = 10000, DEFAULT_JITTER_BAND = 0.2
  When DEFAULT_RETRY_POLICY is called for attempt 1 with random returning 0.5
  Then the wait is 100
  And for attempts 1 to 30 with random returning 1 no wait exceeds 12000 (max times 1 plus the band)
  And DEFAULT_RETRY_POLICY never returns undefined
