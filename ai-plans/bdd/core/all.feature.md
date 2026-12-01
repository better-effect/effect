# core/all

Package `@better-effect/core`, unit `all`: `all` and `allSettled` (result shape, concurrency, fail-fast, endings, iterables).

```gherkin
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/all
  As a developer running several ops together
  I want their values back in the shape I gave them, with bounded concurrency and fail-fast
  so that one problem stops the rest cleanly and I still learn what happened.

  # Local fixtures
  #   delayed(ms, value)  = op that awaits `sleep(ms)` on the run clock and returns value
  #   failAfter(ms, e)    = op that awaits `sleep(ms)` then `fail(e)`
  #   throwAfter(ms, x)   = op that awaits `sleep(ms)` then throws x
  #   child(i, ms)        = op that logs 'start i', awaits `sleep(ms)`, then logs 'done i' and returns i;
  #                         it has an abort listener on its signal that logs 'abort i'
  #   All timing scenarios use the manual clock; "advance by n" moves it n ms and flushes microtasks.
  #   controller = AbortController whose signal is passed as the run context signal

  # ------------------------------------------------------------------ shape and order

  @B-Effect-coreconc01-22 @upstream:Effect.test.ts:1143
  Scenario: a tuple of ops gives a tuple of values typed per position
    Given ops returning 1, 2 and 3
    When `all([a, b, c])` is run
    Then the result is `{ kind: 'ok', value: [1, 2, 3] }`
    And the spec asserts the value type is `[number, number, number]`

  @B-Effect-coreconc01-22 @upstream:Effect.test.ts:1157
  Scenario: a record of ops gives a record typed per key
    Given ops returning 1, '2' and true under keys a, b, c
    When `all({ a, b, c })` is run
    Then the result is `{ kind: 'ok', value: { a: 1, b: '2', c: true } }`
    And the spec asserts the value type is `{ a: number; b: string; c: boolean }`

  @B-Effect-coreconc01-15 @B-Result-coreother04-08 @upstream:Effect.test.ts:837 @upstream:Effect.test.ts:843 @upstream:Effect.test.ts:849 @upstream:Result.test.ts:398
  Scenario Outline: values come back in input order whatever the concurrency
    Given three ops finishing in the order c (1 ms), a (20 ms), b (5 ms) but listed as [a, b, c] returning 'a', 'b', 'c'
    When `all(ops, <options>)` is run and the clock advances by 20 ms
    Then the result is `{ kind: 'ok', value: ['a', 'b', 'c'] }`

    Examples:
      | options                         |
      | { concurrency: 1 }              |
      | { concurrency: 2 }              |
      | { concurrency: 'unbounded' }    |
      | (no options)                    |

  @B-Effect-coreconc01-15 @B-Result-coreother04-08 @upstream:Effect.test.ts:1056 @upstream:Result.test.ts:398
  Scenario: the empty list and the empty record
    When `all([])` and `all({})` are run
    Then the results are `{ kind: 'ok', value: [] }` and `{ kind: 'ok', value: {} }`
    And no op, clock or signal was touched

  @B-Effect-coreconc01-20 @upstream:Effect.test.ts:1091
  Scenario Outline: a record keeps string and symbol keys in key order
    Given `const sym = Symbol('s')` and the record `{ a: opReturning(1), [sym]: opReturning(2) }`
    When `all(record, { concurrency: <n> })` is run
    Then the result is an object with own keys 'a' then `sym` and values 1 and 2
    And when one field fails with 'boom' the result is `{ kind: 'failure', error: 'boom' }`
    And `allSettled(record)` gives `{ a: ok(1), [sym]: ok(2) }`

    Examples:
      | n |
      | 1 |
      | 2 |

  @B-Effect-coreconc01-21 @upstream:Effect.test.ts:1119 @upstream:Effect.test.ts:1131
  Scenario: key order does not depend on which op finishes first
    Given a record whose key a sleeps 20 ms and returns 'A' and whose key b returns 'B' at once
    When `all(record)` and `allSettled(record)` are run and the clock advances by 20 ms
    Then `Object.keys(result)` is ['a', 'b'] for both
    And with b failing with 'boom' instead, `allSettled` still gives keys ['a', 'b'] with `ok('A')` and `err('boom')`

  @B-Effect-coreconc01-25 @upstream:Effect.test.ts:1438 @upstream:Effect.test.ts:1449
  Scenario: the filter recipe keeps input order
    Given `check(x)` returning `x % 2 === 1` after `sleep` of 20 ms for x = 1 and 0 ms otherwise
    And the body `const keep = await use(all(xs.map(check), { concurrency: 2 })); return xs.filter((_, i) => keep[i])`
    When it is run on [1, 2, 3, 4, 5] and the clock advances by 20 ms
    Then the result is `{ kind: 'ok', value: [1, 3, 5] }`
    And on [1, 2] with check(1) finishing last the kept values are [1] and the order matches the input

  @B-Effect-coreconc01-15 @D-61
  Scenario: ops share the caller's deps, signal and clock
    Given three ops reading `deps.tag` and `now()` and returning them, and deps `{ tag: 'T' }` with a manual clock at 100
    When `all([a, b, c])` is run
    Then each op saw tag 'T', `now() === 100` and a signal that is not aborted

  # ------------------------------------------------------------------ concurrency

  @B-Effect-coreconc01-86 @D-61 @Q-B-coreconc01-11 @upstream:Effect.test.ts:4014
  Scenario: without options all ops start at once (re-based: default is concurrent)
    Given x sleeping 50 ms and returning 'a' and y sleeping 1 ms and returning 1, each logging 'start' and 'done' with its name
    When `all([x, y])` is run
    Then the log starts with 'x start', 'y start' before any 'done'
    When the clock advances by 1 ms then by 49 ms
    Then the log continues 'y done', 'x done' and the result is `{ kind: 'ok', value: ['a', 1] }`

  @B-Effect-coreconc01-86 @D-61 @upstream:Effect.test.ts:4032
  Scenario: with concurrency 1 x runs first and y after it (re-based sequential case)
    Given the same x and y
    When `all([x, y], { concurrency: 1 })` is run
    Then the log is 'x start' only until the clock advanced 50 ms
    And then 'x done', 'y start', and after one more ms 'y done'
    And the result is `{ kind: 'ok', value: ['a', 1] }`

  @B-Effect-coreconc01-86 @upstream:Effect.test.ts:4050 @upstream:Effect.test.ts:4067
  Scenario: concurrency 2 runs both at once and a failure of y aborts x
    Given x sleeping 50 ms with an abort listener logging 'abort x' and y failing with 'boom' at 10 ms
    When `all([x, y], { concurrency: 2 })` is run and the clock advances by 10 ms
    Then 'abort x' was logged and the result is `{ kind: 'failure', error: 'boom' }`

  @B-Effect-coreconc01-86 @upstream:Effect.test.ts:4085 @upstream:Effect.test.ts:4103
  Scenario: combining values is plain code over the result
    Given `x` returning 'a' and `y` returning 1
    When `map(all([x, y]), ([a, b]) => a + b)` is run
    Then the result is `{ kind: 'ok', value: 'a1' }`

  @B-Effect-coreconc01-15 @upstream:Effect.test.ts:1056
  Scenario Outline: at most n ops run at once and the next starts when a slot frees
    Given five ops each taking 100 ms that increment a running counter and record its maximum
    When `all(ops, { concurrency: <n> })` is run and the clock advances in steps of 100 ms
    Then the recorded maximum is <n>
    And after the first 100 ms the next op started in each freed slot, in list order
    And the result keeps input order

    Examples:
      | n |
      | 1 |
      | 2 |
      | 3 |

  @B-Effect-coreconc01-16 @upstream:Effect.test.ts:855
  Scenario: sequential run aborted by the caller in the middle
    Given three `child` ops with 300 ms each and `all(children, { concurrency: 1 })`
    And the run started with a controller
    When the clock advances by 800 ms and then the controller is aborted
    Then the recorded finished list is [1, 2], child 3 was started and aborted, no child 4 exists
    And the run ends aborted with the caller's reason

  @B-Effect-coreconc01-16 @upstream:Effect.test.ts:870
  Scenario: unbounded run aborted early records nothing
    Given three `child` ops with 150 ms each under the default concurrency
    When the clock advances by 50 ms and the controller is aborted
    Then no 'done i' was logged and each child logged 'abort i'
    And the run ends aborted with the caller's reason

  @B-Effect-coreconc01-16 @upstream:Effect.test.ts:885
  Scenario: concurrency 2 aborted at 350 ms
    Given four `child` ops with 200 ms each and `all(children, { concurrency: 2 })`
    When the clock advances by 350 ms and the controller is aborted
    Then the finished list is [1, 2], children 3 and 4 had started and were aborted, none after
    And the run ends aborted with the caller's reason

  # ------------------------------------------------------------------ fail-fast

  @B-Effect-coreconc01-17 @upstream:Effect.test.ts:957
  Scenario: the first failure aborts the running ops and prevents later ones
    Given five ops where child i sleeps `i * 100` ms, then records i, and child 3 then fails with 'boom'
    When `all(children)` is run with unbounded concurrency and the clock advances to 300 ms
    Then the result is `{ kind: 'failure', error: 'boom' }` at 300 ms
    And each child records its index when its body runs after the sleep, so the recorded list is [1, 2, 3]
    And children 4 and 5 were aborted while sleeping and their bodies never ran

  @B-Effect-coreconc01-24 @D-38 @core-A3 @upstream:Effect.test.ts:1246
  Scenario: bounded fail-fast aborts the running children in start order and never starts the rest
    Given c1 and c3 sleeping long with abort listeners, a failing op that fails with 'boom' at 100 ms, and c4 that logs 'start 4'
    When `all([c1, failing, c3, c4], { concurrency: 3 })` is run and the clock advances by 100 ms
    Then the abort listeners ran in start order: ['abort 1', 'abort 3']
    And 'start 4' was never logged
    And the result is `{ kind: 'failure', error: 'boom' }`
    And `errors` is absent because those aborts were caused by `all` itself

  @B-Effect-coreconc01-17 @B-Effect-coreconc01-24 @D-38 @Q-B-coreconc03-10
  Scenario: siblings see the failure as their abort reason
    Given a sibling that records `signal.reason` when it is aborted and a second op that fails with the object F
    When `all([sibling, failing])` is run
    Then the sibling's recorded reason is F, the identical object
    And with a sibling aborted by a defect X thrown by the second op the recorded reason is X

  @B-Effect-coreconc01-17 @B-Effect-coreconc01-24
  Scenario: all waits for the aborted siblings' cleanup before it ends
    Given a sibling whose abort cleanup waits 30 ms (`sleep(30, { signal: null })`) before logging 'sibling clean'
    And a second op failing with 'boom' at 10 ms
    When `all` is run and the clock advances by 10 ms
    Then the run is still pending
    When the clock advances by 30 ms
    Then 'sibling clean' was logged before the run settled with `{ kind: 'failure', error: 'boom' }`

  @B-Cause-coreconc01-02 @upstream:Cause.test.ts:300 @upstream:Cause.test.ts:306 @upstream:Cause.test.ts:310
  Scenario: when only aborts end the run, the outcome is aborted with the first reason
    Given three children waiting on their signal and a controller aborted with 'halt'
    When `all(children)` is settled
    Then the outcome is `{ kind: 'aborted', reason: 'halt' }` and `errors` is absent
    And if one child had also failed with 'boom' before the abort the outcome is not 'aborted'

  # ------------------------------------------------------------------ precedence and aggregate

  @B-Cause-coreconc01-03 @D-04 @upstream:Cause.test.ts:317
  Scenario: a defect wins over a failure and the failure is errors
    Given one child failing with 'boom' and another throwing the error X at the same clock tick, in that order
    When `all([failing, throwing])` is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with `errors` equal to ['boom']

  @B-Cause-coreconc01-03 @D-04 @upstream:Cause.test.ts:327
  Scenario: a failure wins over an independent abort and the abort is errors
    Given a child failing with 'boom' and the caller's controller aborted with 'halt' at the same tick, after the failure was observed
    When `all` is settled
    Then the outcome is `{ kind: 'failure', error: 'boom', errors: ['halt'] }`

  @B-Cause-coreconc01-03 @D-04 @upstream:Cause.test.ts:336
  Scenario: two defects become one AggregateError in observation order
    Given two children throwing the errors X1 and X2 at the same tick, X1 first
    When `all` is settled
    Then the outcome is a defect whose value is an `AggregateError`
    And its `errors` is [X1, X2] (the identical instances, in that order)
    And `run` of the same op resolves `{ kind: 'defect', defect }` with that AggregateError

  @B-Cause-coreconc01-03 @D-04 @upstream:Cause.test.ts:342
  Scenario: one aborted, one threw, two failed in one run
    Given four children: C1 aborted by the caller, C2 throws X, C3 fails 'f1', C4 fails 'f2', ending together
    When `all` is settled
    Then the outcome is a defect with X
    And `errors` lists the other independent endings in observation order: the failures 'f1' and 'f2' and the caller's abort reason

  @B-Effect-coreconc01-18 @D-04 @upstream:Effect.test.ts:900
  Scenario: an external abort and a child whose cleanup throws
    Given a child whose abort cleanup throws the error C, a second child waiting, and a controller aborted with 'halt'
    When `all` is settled
    Then the outcome is `{ kind: 'defect', defect: C, errors: ['halt'] }`

  @B-Effect-coreconc01-18 @D-04 @upstream:Effect.test.ts:918
  Scenario: an external abort arriving after a sibling already failed
    Given a child failing with 'boom' at once and a slow sibling whose abort cleanup waits 30 ms
    And the caller's controller aborted with 'halt' while that cleanup is waiting
    When the clock advances by 30 ms and the run is settled
    Then the outcome is `{ kind: 'failure', error: 'boom', errors: ['halt'] }`

  @B-Effect-coreconc01-18 @D-04 @upstream:Effect.test.ts:948
  Scenario: a failure together with a sibling's cleanup defect
    Given a child failing with 'boom' and a sibling whose abort cleanup throws the error C
    When `all` is settled
    Then the outcome is `{ kind: 'defect', defect: C, errors: ['boom'] }`

  @B-Effect-coreconc01-88 @D-04 @upstream:Effect.test.ts:4452
  Scenario Outline: recovery never hides a defect that came with a typed failure
    Given an `all` that ends with the failure 'boom' and the defect X together
    When it is wrapped as <wrapper> and settled
    Then the outcome is `{ kind: 'defect', defect: X }`
    And the handler (a spy) was never called

    Examples:
      | wrapper                                             |
      | orElse(all, spy)                                    |
      | recover(all, { Boom: spy }) with a tagged failure   |
      | map(orElse(all, onFailure), onSuccess)              |
      | orElse(all, () => undefined)                        |

  @B-Effect-coreconc01-88 @D-04 @upstream:Effect.test.ts:4474
  Scenario: a failure together with a sibling abort is still recoverable
    Given an `all` where one child fails with 'boom' and a sibling is aborted by `all` itself
    When it is wrapped as `orElse(all, () => 'recovered')`, `map(orElse(all, onFailure), onSuccess)` and `orElse(all, () => undefined)`
    Then the results are `{ kind: 'ok', value: 'recovered' }`, the folded value, and `{ kind: 'ok', value: undefined }`
    And each handler ran once

  @B-Effect-coreconc01-88 @D-04 @upstream:Effect.test.ts:4485
  Scenario: mapError changes only the typed failure and keeps defect and abort
    Given `mapError(all, (e) => 'mapped:' + e)` over three runs: failure 'boom', defect X, and caller abort 'halt'
    When each is settled
    Then the outcomes are failure 'mapped:boom', defect X (same instance) and aborted 'halt'
    And the mapper was called once, for the failure only

  # ------------------------------------------------------------------ iterables

  @B-Effect-coreconc01-19 @D-61 @core-A11 @Q-B-coreconc01-07 @upstream:Effect.test.ts:973
  Scenario Outline: any iterable of ops is accepted
    Given the ops a (returns 1) and b (returns 2) given as <iterable>
    When `all(iterable)` is run
    Then the result is `{ kind: 'ok', value: [1, 2] }`

    Examples:
      | iterable                          |
      | an array                          |
      | a Set of ops                      |
      | a generator function's iterator   |
      | the values of a Map               |

  @B-Effect-coreconc01-19 @D-61 @core-A11 @upstream:Effect.test.ts:999
  Scenario: under bounded concurrency the next op is pulled only when a slot frees
    Given a generator that logs 'pull i' each time it yields op i (each taking 100 ms), five ops in all
    When `all(generator(), { concurrency: 2 })` is run
    Then the log shows only 'pull 1', 'pull 2' at the start
    When the clock advances by 100 ms
    Then 'pull 3' and 'pull 4' appear next, and not 'pull 5' before another slot frees

  @B-Effect-coreconc01-19 @D-61 @upstream:Effect.test.ts:1026
  Scenario: a producer that throws aborts the running ops and ends as a defect
    Given a generator that yields a long-running op with an abort listener and then throws the error P
    And the long-running op's abort cleanup throws the error C
    When `all(generator(), { concurrency: 2 })` is settled
    Then the running op was aborted and `all` waited for its cleanup
    And the outcome is a defect; with no throwing cleanup it is `{ kind: 'defect', defect: P }`, with the throwing cleanup `defect` is C and `errors` is [P]

  @B-Effect-coreconc01-19 @core-A11 @D-61
  Scenario: a single-use generator is consumed per run
    Given an op built once as `const o = all(generatorOfTwoOps())`
    When `o` is run twice
    Then the first result is `{ kind: 'ok', value: [1, 2] }`
    And the second run sees an exhausted generator and gives `ok([])`

  @B-Effect-coreconc01-19 @D-61
  Scenario: a bounded run does not pull the iterable once the run has failed
    Given a generator that logs each pull, `concurrency: 1`, and the first op fails with 'boom'
    When `all(generator(), { concurrency: 1 })` is run
    Then the result is `{ kind: 'failure', error: 'boom' }` and only one pull was logged

  # ------------------------------------------------------------------ allSettled

  @B-Effect-coreconc01-23 @upstream:Effect.test.ts:1197
  Scenario: allSettled runs every op even after a failure
    Given three ops logging 'one', 'two', 'three' where the second fails with 'boom'
    When `allSettled([a, b, c], { concurrency: 1 })` is run
    Then the log is ['one', 'two', 'three']
    And the result is `ok([ok(1), err('boom'), ok(3)])` with 3 as the third value

  @B-Effect-coreconc01-23 @B-Effect-coreconc01-21 @upstream:Effect.test.ts:1228
  Scenario: allSettled on a record gives one Result per key in key order
    Given ops a returning 1, b failing with 'boom', c returning true
    When `allSettled({ a, b, c })` is run
    Then the result is `ok({ a: ok(1), b: err('boom'), c: ok(true) })`
    And the spec asserts the result type `{ a: Result<number, string>; b: Result<never, string>; c: Result<boolean, never> }` is per key

  @B-Effect-coreconc01-23 @upstream:Effect.test.ts:1277 @upstream:Effect.test.ts:1285
  Scenario Outline: partition and validate recipes over allSettled keep input order
    Given six ops for the numbers 0 to 5 where even numbers fail with their own value and odd numbers return it
    When `allSettled(ops, <options>)` results are split into values and failures by plain code
    Then the values are [1, 3, 5] and the failures are [0, 2, 4]

    Examples:
      | options                   |
      | { concurrency: 1 }        |
      | { concurrency: 'unbounded' } |

  @B-Effect-coreconc01-23 @upstream:Effect.test.ts:1293 @upstream:Effect.test.ts:1301
  Scenario: all-success and all-failure partitions
    Given three ops that all succeed, then three that all fail
    When their `allSettled` results are split
    Then the first split has no failures and three values, the second three failures and no values

  @B-Effect-coreconc01-23 @upstream:Effect.test.ts:1366 @upstream:Effect.test.ts:1373 @upstream:Effect.test.ts:1382
  Scenario: allSettled with an empty input and with every shape
    When `allSettled([])` and `allSettled({})` are run
    Then the results are `{ kind: 'ok', value: [] }` and `{ kind: 'ok', value: {} }`

  @B-Effect-coreconc01-23 @D-61
  Scenario: a defect still stops allSettled
    Given three children where child 2 throws the error X and child 3 is long running with an abort listener
    When `allSettled` is settled
    Then the outcome is `{ kind: 'defect', defect: X }` and child 3 was aborted

  @B-Effect-coreconc01-23 @D-61
  Scenario: a caller abort still stops allSettled
    Given three long-running children and the controller aborted with 'halt'
    When `allSettled(children)` is settled
    Then every child was aborted with 'halt' and awaited
    And the outcome is `{ kind: 'aborted', reason: 'halt' }`

  # ------------------------------------------------------------------ invalid

  @B-Effect-coreconc01-15 @D-61
  Scenario Outline: an invalid concurrency rejects with RangeError when the op runs
    Given `const o = all([a, b], { concurrency: <value> })`
    Then building it did not throw
    When `o` is settled
    Then the outcome is a defect whose value is a `RangeError`
    And neither a nor b was started

    Examples:
      | value |
      | 0     |
      | -1    |
      | 1.5   |
      | NaN   |
      | 'x'   |
      | Infinity |

  @B-Effect-coreconc01-15 @D-61
  Scenario: the same invalid values are rejected by allSettled
    Given `allSettled([a], { concurrency: 0 })`
    When it is settled
    Then the outcome is a defect with a `RangeError`

  @B-Result-coreother04-08 @B-Effect-coreconc01-17
  Scenario: if one op fails the whole all fails with that failure
    Given ops a (returns 1) and b (fails with 'bad')
    When `all([a, b])` is run
    Then the result is `{ kind: 'failure', error: 'bad' }` with the identical failure value

  # ------------------------------------------------------------------ exceptional

  @B-Effect-coreconc01-16 @D-38
  Scenario: caller abort aborts every running op with the caller's reason and awaits them
    Given three children with abort listeners that record `signal.reason`, each cleanup taking 20 ms
    When the controller is aborted with 'halt' and the clock advances by 20 ms
    Then each child recorded the reason 'halt'
    And the run resolved `{ kind: 'aborted', reason: 'halt' }` only after the last cleanup finished

  @B-Effect-coreconc01-16 @core-A6
  Scenario: no abort listener is left on the caller's signal
    Given a caller signal whose `addEventListener` and `removeEventListener` are counted
    When `all(children)` runs to success, to a failure, and to a caller abort in three runs
    Then after each run the number of active 'abort' listeners the library added is 0
    And running `all` 10 000 times sequentially under one long-lived signal produces no listener-count warning

  @B-Effect-coreconc01-17
  Scenario: building all runs nothing
    Given op spies and an iterable spy
    When `all(ops)`, `all(generator())` and `allSettled(ops)` are built
    Then no op body ran and the generator was not advanced
    When one of them is run twice
    Then each op body ran twice in total
```
