/*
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

Unit tests are generated from this BDD description.
*/

import { describe, expect, it } from '@rstest/core';
import { all, allSettled } from '../src/all.ts';
import { op } from '../src/op.ts';
import { recover } from '../src/recover.ts';
import { err, ok } from '../src/result.ts';
import type { Result } from '../src/result.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import { map, mapError, orElse } from '../src/transform.ts';
import type { AllOptions, Op, OpContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { expectType } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import {
  abortAware,
  defectOf,
  delayed,
  failAfter,
  failing,
  failureOf,
  flush,
  flushAll,
  reasonOf,
  returning,
  settledPlain,
  spy,
  suppressedOf,
  throwNow,
  throwing,
} from './support/ops.ts';
import { start } from './support/started.ts';

// ---------------------------------------------------------------- fixtures

class Boom extends NamedError('Boom')<{ n: number }> {}

/** Logs start, waits `ms` on the run clock, logs done and returns `index`. Logs 'abort i' when its signal fires. */
function child(index: number, ms: number, log: string[]): Op<number> {
  return op('all-468')(async (ctx) => {
    log.push(`start ${String(index)}`);
    ctx.signal.addEventListener(
      'abort',
      () => {
        log.push(`abort ${String(index)}`);
      },
      { once: true },
    );
    await ctx.sleep(ms);
    log.push(`done ${String(index)}`);
    return index;
  });
}

/** Like `child` for named values: logs '<name> start' and '<name> done'. */
function named<A>(name: string, ms: number, value: A, log: string[]): Op<A> {
  return op('all-485')(async (ctx) => {
    log.push(`${name} start`);
    await ctx.sleep(ms);
    log.push(`${name} done`);
    return value;
  });
}

interface LingerOptions {
  /** How long the abort cleanup waits (not tied to any signal). */
  readonly cleanupMs?: number;
  /** When present the cleanup throws this instead of rethrowing the abort reason. */
  readonly cleanupError?: unknown;
}

/** Waits long; on abort records the reason seen, optionally cleans up for a while, then rethrows. */
function lingering(
  label: string,
  log: string[],
  reasons: unknown[],
  options: LingerOptions = {},
): Op<string> {
  return op('all-507')(async (ctx) => {
    try {
      await ctx.sleep(1_000_000);
      return label;
    } catch (thrown) {
      reasons.push(thrown);
      log.push(`abort ${label}`);
      if (options.cleanupMs !== undefined) {
        await ctx.sleep(options.cleanupMs, { signal: null });
      }
      if ('cleanupError' in options) {
        throwNow(options.cleanupError);
      }
      log.push(`clean ${label}`);
      throw thrown;
    }
  });
}

/** Counts how often its body ran. */
function counted(counter: { n: number }, value: number): Op<number> {
  return op('all-528')(() => {
    counter.n += 1;
    return Promise.resolve(value);
  });
}

function numberOp(n: number): Op<number, number> {
  return op<{ errors: number }>('all-535')((ctx) =>
    n % 2 === 0 ? ctx.fail(n) : Promise.resolve(n),
  );
}

function finishedOf(log: string[]): number[] {
  return log.filter((entry) => entry.startsWith('done ')).map((entry) => Number(entry.slice(5)));
}

function valueOf<A, E>(outcome: Result<A, E>): A {
  if (outcome.kind !== 'ok') {
    throw new Error('expected an ok outcome');
  }
  return outcome.value;
}

describe('core/all', () => {
  // ------------------------------------------------------------------ shape and order

  it('[B-Effect-coreconc01-22] a tuple of ops gives a tuple of values typed per position', async () => {
    const result = await run(all([returning(1), returning(2), returning(3)]));
    expect(result).toEqual({ kind: 'ok', value: [1, 2, 3] });
    if (result.kind === 'ok') {
      expectType<[number, number, number]>()(result.value);
    }
  });

  it('[B-Effect-coreconc01-22] a record of ops gives a record typed per key', async () => {
    const result = await run(all({ a: returning(1), b: returning('2'), c: returning(true) }));
    expect(result).toEqual({ kind: 'ok', value: { a: 1, b: '2', c: true } });
    if (result.kind === 'ok') {
      expectType<{ a: number; b: string; c: boolean }>()(result.value);
    }
  });

  const orderRows: ReadonlyArray<{
    readonly name: string;
    readonly options?: AllOptions;
  }> = [
    { name: 'concurrency 1', options: { concurrency: 1 } },
    { name: 'concurrency 2', options: { concurrency: 2 } },
    { name: "concurrency 'unbounded'", options: { concurrency: 'unbounded' } },
    { name: 'no options' },
  ];
  for (const row of orderRows) {
    it(`[B-Effect-coreconc01-15] values come back in input order whatever the concurrency: ${row.name}`, async () => {
      const ops = [delayed(20, 'a'), delayed(5, 'b'), delayed(1, 'c')];
      const started = await start(all(ops, row.options));
      await started.clock.advance(30);
      expect(await started.pending).toEqual({
        kind: 'ok',
        value: ['a', 'b', 'c'],
      });
    });
  }

  it('[B-Effect-coreconc01-15] the empty list and the empty record', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const ctx = { clock, signal: controller.signal };
    expect(await run(all([]), {}, ctx)).toEqual({ kind: 'ok', value: [] });
    expect(await run(all({}), {}, ctx)).toEqual({ kind: 'ok', value: {} });
    expect(clock.pending()).toBe(0);
    expect(abortListenerCount(controller.signal)).toBe(0);
    expect(controller.signal.aborted).toBe(false);
  });

  for (const concurrency of [1, 2]) {
    it(`[B-Effect-coreconc01-20] a record keeps string and symbol keys in key order: concurrency ${String(concurrency)}`, async () => {
      const sym = Symbol('s');
      const options: AllOptions = { concurrency };
      const result = await run(all({ a: returning(1), [sym]: returning(2) }, options));
      expect(result.kind).toBe('ok');
      const value = valueOf(result);
      expect(Reflect.ownKeys(value)).toEqual(['a', sym]);
      expect(Reflect.get(value, 'a')).toBe(1);
      expect(Reflect.get(value, sym)).toBe(2);

      const failed = await run(all({ a: returning(1), [sym]: failing('boom') }, options));
      expect(failed).toEqual({ kind: 'failure', error: 'boom' });

      const settledRecord = valueOf(
        await run(allSettled({ a: returning(1), [sym]: returning(2) })),
      );
      expect(Reflect.ownKeys(settledRecord)).toEqual(['a', sym]);
      expect(Reflect.get(settledRecord, 'a')).toEqual(ok(1));
      expect(Reflect.get(settledRecord, sym)).toEqual(ok(2));
    });
  }

  it('[B-Effect-coreconc01-21] key order does not depend on which op finishes first', async () => {
    const together = await start(all({ a: delayed(20, 'A'), b: returning('B') }));
    const settledRun = await start(allSettled({ a: delayed(20, 'A'), b: returning('B') }));
    const withFailure = await start(allSettled({ a: delayed(20, 'A'), b: failing('boom') }));
    await Promise.all([
      together.clock.advance(20),
      settledRun.clock.advance(20),
      withFailure.clock.advance(20),
    ]);
    const first = await together.pending;
    const second = await settledRun.pending;
    const third = await withFailure.pending;
    expect(first).toEqual({ kind: 'ok', value: { a: 'A', b: 'B' } });
    expect(first.kind === 'ok' ? Object.keys(first.value) : []).toEqual(['a', 'b']);
    expect(second.kind === 'ok' ? Object.keys(second.value) : []).toEqual(['a', 'b']);
    expect(third).toEqual({
      kind: 'ok',
      value: { a: ok('A'), b: err('boom') },
    });
    expect(third.kind === 'ok' ? Object.keys(third.value) : []).toEqual(['a', 'b']);
  });

  it('[B-Effect-coreconc01-25] the filter recipe keeps input order', async () => {
    const check = (x: number): Op<boolean> => delayed(x === 1 ? 20 : 0, x % 2 === 1);
    const filterOdd = (xs: number[]): Op<number[]> =>
      op('filterOdd')(async (ctx) => {
        const keep = await ctx.use(all(xs.map(check), { concurrency: 2 }));
        return xs.filter((_, i) => keep[i]);
      });
    const five = await start(filterOdd([1, 2, 3, 4, 5]));
    await five.clock.advance(20);
    expect(await five.pending).toEqual({ kind: 'ok', value: [1, 3, 5] });
    const two = await start(filterOdd([1, 2]));
    await two.clock.advance(20);
    expect(await two.pending).toEqual({ kind: 'ok', value: [1] });
  });

  it("[B-Effect-coreconc01-15] ops share the caller's deps, signal and clock", async () => {
    const reader = (): Op<{ tag: string; at: number; aborted: boolean }, never, { tag: string }> =>
      op<{ deps: { tag: string } }>('reader')((ctx) =>
        Promise.resolve({
          tag: ctx.deps.tag,
          at: ctx.now(),
          aborted: ctx.signal.aborted,
        }),
      );
    const controller = new AbortController();
    const result = await run(
      all([reader(), reader(), reader()]),
      { tag: 'T' },
      { clock: manualClock(100), signal: controller.signal },
    );
    const seen = valueOf(result);
    expect(seen).toHaveLength(3);
    for (const entry of seen) {
      expect(entry).toEqual({ tag: 'T', at: 100, aborted: false });
    }
  });

  // ------------------------------------------------------------------ concurrency

  it('[B-Effect-coreconc01-86] without options all ops start at once', async () => {
    const log: string[] = [];
    const started = await start(all([named('x', 50, 'a', log), named('y', 1, 1, log)]));
    expect(log).toEqual(['x start', 'y start']);
    await started.clock.advance(1);
    expect(log).toEqual(['x start', 'y start', 'y done']);
    await started.clock.advance(49);
    expect(log).toEqual(['x start', 'y start', 'y done', 'x done']);
    expect(await started.pending).toEqual({ kind: 'ok', value: ['a', 1] });
  });

  it('[B-Effect-coreconc01-86] with concurrency 1 x runs first and y after it', async () => {
    const log: string[] = [];
    const started = await start(
      all([named('x', 50, 'a', log), named('y', 1, 1, log)], {
        concurrency: 1,
      }),
    );
    expect(log).toEqual(['x start']);
    await started.clock.advance(49);
    expect(log).toEqual(['x start']);
    await started.clock.advance(1);
    expect(log).toEqual(['x start', 'x done', 'y start']);
    await started.clock.advance(1);
    expect(log).toEqual(['x start', 'x done', 'y start', 'y done']);
    expect(await started.pending).toEqual({ kind: 'ok', value: ['a', 1] });
  });

  it('[B-Effect-coreconc01-86] concurrency 2 runs both at once and a failure of y aborts x', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const x = lingering('x', log, reasons);
    const started = await start(all([x, failAfter(10, 'boom')], { concurrency: 2 }));
    await started.clock.advance(10);
    expect(log).toContain('abort x');
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
  });

  it('[B-Effect-coreconc01-86] combining values is plain code over the result', async () => {
    const combined = map(all([returning('a'), returning(1)]), ([a, b]) => a + String(b));
    expect(await run(combined)).toEqual({ kind: 'ok', value: 'a1' });
  });

  for (const n of [1, 2, 3]) {
    it(`[B-Effect-coreconc01-15] at most n ops run at once and the next starts when a slot frees: n = ${String(n)}`, async () => {
      const state = { running: 0, max: 0 };
      const starts: number[] = [];
      const slow = (i: number): Op<number> =>
        op('slow')(async (ctx) => {
          state.running += 1;
          state.max = Math.max(state.max, state.running);
          starts.push(i);
          await ctx.sleep(100);
          state.running -= 1;
          return i;
        });
      const started = await start(all([1, 2, 3, 4, 5].map(slow), { concurrency: n }));
      expect(starts).toEqual([1, 2, 3, 4, 5].slice(0, n));
      await started.clock.advance(100);
      expect(starts).toEqual([1, 2, 3, 4, 5].slice(0, Math.min(5, 2 * n)));
      await started.clock.advance(1000);
      expect(state.max).toBe(n);
      expect(await started.pending).toEqual({
        kind: 'ok',
        value: [1, 2, 3, 4, 5],
      });
    });
  }

  it('[B-Effect-coreconc01-16] sequential run aborted by the caller in the middle', async () => {
    const log: string[] = [];
    const started = await start(
      all(
        [1, 2, 3].map((i) => child(i, 300, log)),
        { concurrency: 1 },
      ),
    );
    await started.clock.advance(800);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(finishedOf(log)).toEqual([1, 2]);
    expect(log).toContain('start 3');
    expect(log).toContain('abort 3');
    expect(log).not.toContain('start 4');
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-16] unbounded run aborted early records nothing', async () => {
    const log: string[] = [];
    const started = await start(all([1, 2, 3].map((i) => child(i, 150, log))));
    await started.clock.advance(50);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(finishedOf(log)).toEqual([]);
    for (const i of [1, 2, 3]) {
      expect(log).toContain(`abort ${String(i)}`);
    }
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-Effect-coreconc01-16] concurrency 2 aborted at 350 ms', async () => {
    const log: string[] = [];
    const started = await start(
      all(
        [1, 2, 3, 4].map((i) => child(i, 200, log)),
        { concurrency: 2 },
      ),
    );
    await started.clock.advance(350);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(finishedOf(log)).toEqual([1, 2]);
    expect(log).toContain('start 3');
    expect(log).toContain('start 4');
    expect(log).toContain('abort 3');
    expect(log).toContain('abort 4');
    expect(log.filter((entry) => entry.startsWith('start '))).toHaveLength(4);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------------ fail-fast

  it('[B-Effect-coreconc01-17] the first failure aborts the running ops and prevents later ones', async () => {
    const recorded: number[] = [];
    const aborted: number[] = [];
    const sleeper = (i: number): Op<number, string> =>
      op<{ errors: string }>('sleeper')(async (ctx) => {
        try {
          await ctx.sleep(i * 100);
        } catch (thrown) {
          aborted.push(i);
          throw thrown;
        }
        recorded.push(i);
        if (i === 3) {
          return ctx.fail('boom');
        }
        return i;
      });
    const started = await start(all([1, 2, 3, 4, 5].map(sleeper)));
    await started.clock.advance(300);
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
    expect(started.clock.monotonic()).toBe(300);
    expect(recorded).toEqual([1, 2, 3]);
    expect(aborted.toSorted()).toEqual([4, 5]);
  });

  it('[B-Effect-coreconc01-24] bounded fail-fast aborts the running children in start order and never starts the rest', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const c4 = op('c4')(() => {
      log.push('start 4');
      return Promise.resolve('four');
    });
    const ops = [
      lingering('1', log, reasons),
      failAfter(100, 'boom'),
      lingering('3', log, reasons),
      c4,
    ];
    const started = await start(all(ops, { concurrency: 3 }));
    await started.clock.advance(100);
    const outcome = await started.pending;
    expect(log).toEqual(['abort 1', 'clean 1', 'abort 3', 'clean 3']);
    expect(log).not.toContain('start 4');
    expect(outcome).toEqual({ kind: 'failure', error: 'boom' });
    expect(suppressedOf(outcome)).toBeUndefined();
    expect('errors' in outcome).toBe(false);
  });

  it('[B-Effect-coreconc01-17] siblings see the failure as their abort reason', async () => {
    const failure = { code: 'F' };
    const reasons: unknown[] = [];
    const log: string[] = [];
    const first = await start(all([lingering('s', log, reasons), failing(failure)]));
    const outcome = await first.pending;
    expect(failureOf(outcome)).toBe(failure);
    expect(reasons).toHaveLength(1);
    expect(reasons[0]).toBe(failure);

    const defect = new Error('defect-reason');
    const defectReasons: unknown[] = [];
    const second = await start(all([lingering('s', log, defectReasons), throwing(defect)]));
    const defectOutcome = await second.pending;
    expect(defectOf(defectOutcome)).toBe(defect);
    expect(defectReasons).toHaveLength(1);
    expect(defectReasons[0]).toBe(defect);
  });

  it("[B-Effect-coreconc01-17] all waits for the aborted siblings' cleanup before it ends", async () => {
    const log: string[] = [];
    const sibling = lingering('sibling', log, [], { cleanupMs: 30 });
    const started = await start(all([sibling, failAfter(10, 'boom')]));
    await started.clock.advance(10);
    expect(started.isDone()).toBe(false);
    expect(log).toEqual(['abort sibling']);
    await started.clock.advance(30);
    expect(log).toEqual(['abort sibling', 'clean sibling']);
    expect(await started.pending).toEqual({ kind: 'failure', error: 'boom' });
  });

  it('[B-Cause-coreconc01-02] when only aborts end the run, the outcome is aborted with the first reason', async () => {
    const started = await start(all([abortAware(), abortAware(), abortAware()]));
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(suppressedOf(outcome)).toBeUndefined();

    const mixed = await start(all([abortAware(), failAfter(10, 'boom')]));
    await mixed.clock.advance(10);
    mixed.controller.abort('halt');
    const mixedOutcome = await mixed.pending;
    expect(mixedOutcome.kind).not.toBe('aborted');
    expect(failureOf(mixedOutcome)).toBe('boom');
  });

  // ------------------------------------------------------------------ precedence and aggregate

  it('[B-Cause-coreconc01-03] a defect wins over a failure and the failure is errors', async () => {
    const x = new Error('defect-x');
    const outcome = await settledPlain(all([failing('boom'), throwing(x)]));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    expect(suppressedOf(outcome)).toEqual(['boom']);
  });

  it('[B-Cause-coreconc01-03] a failure wins over an independent abort and the abort is errors', async () => {
    const log: string[] = [];
    const started = await start(
      all([lingering('sibling', log, [], { cleanupMs: 30 }), failAfter(10, 'boom')]),
    );
    await started.clock.advance(10);
    started.controller.abort('halt');
    await started.clock.advance(30);
    expect(await started.pending).toEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  it('[B-Cause-coreconc01-03] two defects become one AggregateError in observation order', async () => {
    const x1 = new Error('x1');
    const x2 = new Error('x2');
    const outcome = await settledPlain(all([throwing(x1), throwing(x2)]));
    const aggregate = defectOf(outcome);
    expect(aggregate).toBeInstanceOf(AggregateError);
    const errors = aggregate instanceof AggregateError ? (aggregate.errors as unknown[]) : [];
    expect(errors).toHaveLength(2);
    expect(errors[0]).toBe(x1);
    expect(errors[1]).toBe(x2);
    const viaRun = await run(all([throwing(x1), throwing(x2)]));
    expect(viaRun.kind).toBe('defect');
    expect(viaRun.kind === 'defect' && viaRun.defect instanceof AggregateError).toBe(true);
  });

  it('[B-Cause-coreconc01-03] one aborted, one threw, two failed in one run', async () => {
    const x = new Error('defect-x');
    const go = deferred<undefined>();
    const afterGo = (end: () => never): Op<never> =>
      op('all-926')<never>(async () => {
        await go.promise;
        return end();
      });
    const failWith = (error: string): Op<never, string> =>
      op<{ errors: string }>('failWith')(async (ctx) => {
        await go.promise;
        return ctx.fail(error);
      });
    const started = await start(
      all([abortAware(), afterGo(() => throwNow(x)), failWith('f1'), failWith('f2')]),
    );
    go.resolve(undefined);
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    const lost = suppressedOf(outcome) ?? [];
    expect(lost).toHaveLength(3);
    expect(new Set(lost)).toEqual(new Set(['f1', 'f2', 'halt']));
    expect(lost.indexOf('f1')).toBeLessThan(lost.indexOf('f2'));
  });

  it('[B-Effect-coreconc01-18] an external abort and a child whose cleanup throws', async () => {
    const cleanupError = new Error('cleanup-c');
    const log: string[] = [];
    const started = await start(all([lingering('a', log, [], { cleanupError }), abortAware()]));
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toEqual(['halt']);
  });

  it('[B-Effect-coreconc01-18] an external abort arriving after a sibling already failed', async () => {
    const log: string[] = [];
    const started = await start(
      all([lingering('slow', log, [], { cleanupMs: 30 }), failing('boom')]),
    );
    expect(log).toEqual(['abort slow']);
    started.controller.abort('halt');
    await started.clock.advance(30);
    expect(await started.pending).toEqual({
      kind: 'failure',
      error: 'boom',
      errors: ['halt'],
    });
  });

  it("[B-Effect-coreconc01-18] a failure together with a sibling's cleanup defect", async () => {
    const cleanupError = new Error('cleanup-c');
    const started = await start(all([lingering('a', [], [], { cleanupError }), failing('boom')]));
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(cleanupError);
    expect(suppressedOf(outcome)).toEqual(['boom']);
  });

  const wrapperRows: ReadonlyArray<string> = [
    'orElse(all, spy)',
    'recover(all, { Boom: spy }) with a tagged failure',
    'map(orElse(all, onFailure), onSuccess)',
    'orElse(all, () => undefined)',
  ];
  for (const wrapper of wrapperRows) {
    it(`[B-Effect-coreconc01-88] recovery never hides a defect that came with a typed failure: ${wrapper}`, async () => {
      const x = new Error('defect-x');
      const handler = spy((e: unknown) => `handled ${String(e)}`);
      const onSuccess = spy((value: string) => `folded ${value}`);
      const combined = all([failing('boom'), throwing(x)]);
      const taggedCombined = all([failing(new Boom({ n: 1 })), throwing(x)]);
      let target: Op<unknown, unknown>;
      switch (wrapper) {
        case 'orElse(all, spy)':
          target = orElse(combined, handler.fn);
          break;
        case 'recover(all, { Boom: spy }) with a tagged failure':
          target = recover(taggedCombined, { Boom: handler.fn });
          break;
        case 'map(orElse(all, onFailure), onSuccess)':
          target = map(
            orElse(combined, () => 'fallback'),
            (value) => onSuccess.fn(String(value)),
          );
          break;
        default:
          target = orElse(combined, () => undefined);
          break;
      }
      const outcome = await settledPlain(target);
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBe(x);
      expect(handler.calls).toEqual([]);
      expect(onSuccess.calls).toEqual([]);
    });
  }

  it('[B-Effect-coreconc01-88] a failure together with a sibling abort is still recoverable', async () => {
    const make = () => all([failAfter(10, 'boom'), abortAware()]);
    const onFailure = spy((e: string) => `f:${e}`);
    const onSuccess = spy((value: unknown) => `folded ${String(value)}`);
    const plain = spy((e: string) => `recovered ${e}`);
    const undef = spy((e: string) => (e === '' ? 'x' : undefined));

    const a = await start(orElse(make(), plain.fn));
    await a.clock.advance(10);
    expect(await a.pending).toEqual({ kind: 'ok', value: 'recovered boom' });

    const b = await start(map(orElse(make(), onFailure.fn), onSuccess.fn));
    await b.clock.advance(10);
    expect(await b.pending).toEqual({ kind: 'ok', value: 'folded f:boom' });

    const c = await start(orElse(make(), undef.fn));
    await c.clock.advance(10);
    expect(await c.pending).toEqual({ kind: 'ok', value: undefined });

    expect(plain.calls).toHaveLength(1);
    expect(onFailure.calls).toHaveLength(1);
    expect(onSuccess.calls).toHaveLength(1);
    expect(undef.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-88] mapError changes only the typed failure and keeps defect and abort', async () => {
    const mapper = spy((e: string) => `mapped:${e}`);
    const x = new Error('defect-x');
    const failed = await settledPlain(mapError(all([failing('boom')]), mapper.fn));
    expect(failed).toEqual({ kind: 'failure', error: 'mapped:boom' });
    const defect = await settledPlain(mapError(all([throwing(x)]), mapper.fn));
    expect(defect.kind).toBe('defect');
    expect(defectOf(defect)).toBe(x);
    const started = await start(mapError(all([abortAware()]), mapper.fn));
    started.controller.abort('halt');
    const aborted = await started.pending;
    expect(reasonOf(aborted)).toBe('halt');
    expect(mapper.calls).toEqual([['boom']]);
  });

  // ------------------------------------------------------------------ iterables

  const iterableRows: ReadonlyArray<{
    readonly name: string;
    readonly make: () => Iterable<Op<number>>;
  }> = [
    { name: 'an array', make: () => [returning(1), returning(2)] },
    { name: 'a Set of ops', make: () => new Set([returning(1), returning(2)]) },
    {
      name: "a generator function's iterator",
      make: () =>
        (function* () {
          yield returning(1);
          yield returning(2);
        })(),
    },
    {
      name: 'the values of a Map',
      make: () =>
        new Map([
          ['a', returning(1)],
          ['b', returning(2)],
        ]).values(),
    },
  ];
  for (const row of iterableRows) {
    it(`[B-Effect-coreconc01-19] any iterable of ops is accepted: ${row.name}`, async () => {
      expect(await run(all(row.make()))).toEqual({ kind: 'ok', value: [1, 2] });
    });
  }

  it('[B-Effect-coreconc01-19] under bounded concurrency the next op is pulled only when a slot frees', async () => {
    const log: string[] = [];
    const generator = function* (): Generator<Op<number>> {
      for (const i of [1, 2, 3, 4, 5]) {
        log.push(`pull ${String(i)}`);
        yield delayed(100, i);
      }
    };
    const started = await start(all(generator(), { concurrency: 2 }));
    expect(log).toEqual(['pull 1', 'pull 2']);
    await started.clock.advance(100);
    expect(log).toEqual(['pull 1', 'pull 2', 'pull 3', 'pull 4']);
    await started.clock.advance(1000);
    expect(await started.pending).toEqual({
      kind: 'ok',
      value: [1, 2, 3, 4, 5],
    });
  });

  it('[B-Effect-coreconc01-19] a producer that throws aborts the running ops and ends as a defect', async () => {
    const producerError = new Error('producer-p');
    const cleanupError = new Error('cleanup-c');
    const make = (cleanup: { cleanupError: unknown } | undefined, log: string[]) =>
      (function* (): Generator<Op<string>> {
        yield lingering('long', log, [], cleanup ?? {});
        throw producerError;
      })();

    const plainLog: string[] = [];
    const plain = await start(all(make(undefined, plainLog), { concurrency: 2 }));
    const plainOutcome = await plain.pending;
    expect(plainLog).toEqual(['abort long', 'clean long']);
    expect(plainOutcome.kind).toBe('defect');
    expect(defectOf(plainOutcome)).toBe(producerError);

    const throwingLog: string[] = [];
    const withCleanup = await start(all(make({ cleanupError }, throwingLog), { concurrency: 2 }));
    const cleanupOutcome = await withCleanup.pending;
    expect(throwingLog).toEqual(['abort long']);
    expect(defectOf(cleanupOutcome)).toBe(cleanupError);
    expect(suppressedOf(cleanupOutcome)).toEqual([producerError]);
  });

  it('[B-Effect-coreconc01-19] a single-use generator is consumed per run', async () => {
    const source = (function* (): Generator<Op<number>> {
      yield returning(1);
      yield returning(2);
    })();
    const o = all(source);
    expect(await run(o)).toEqual({ kind: 'ok', value: [1, 2] });
    expect(await run(o)).toEqual({ kind: 'ok', value: [] });
  });

  it('[B-Effect-coreconc01-19] a bounded run does not pull the iterable once the run has failed', async () => {
    const log: string[] = [];
    const generator = function* (): Generator<Op<number, string>> {
      for (const i of [1, 2, 3]) {
        log.push(`pull ${String(i)}`);
        yield i === 1 ? failing('boom') : returning(i);
      }
    };
    const result = await run(all(generator(), { concurrency: 1 }));
    expect(result).toEqual({ kind: 'failure', error: 'boom' });
    expect(log).toEqual(['pull 1']);
  });

  // ------------------------------------------------------------------ allSettled

  it('[B-Effect-coreconc01-23] allSettled runs every op even after a failure', async () => {
    const log: string[] = [];
    const a = op('a')(() => {
      log.push('one');
      return Promise.resolve(1);
    });
    const b = op<{ errors: string }>('b')((ctx) => {
      log.push('two');
      return ctx.fail('boom');
    });
    const c = op('c')(() => {
      log.push('three');
      return Promise.resolve(3);
    });
    const result = await run(allSettled([a, b, c], { concurrency: 1 }));
    expect(log).toEqual(['one', 'two', 'three']);
    expect(result).toEqual({ kind: 'ok', value: [ok(1), err('boom'), ok(3)] });
  });

  it('[B-Effect-coreconc01-23] allSettled on a record gives one Result per key in key order', async () => {
    const result = await run(
      allSettled({ a: returning(1), b: failing('boom'), c: returning(true) }),
    );
    expect(result).toEqual({
      kind: 'ok',
      value: { a: ok(1), b: err('boom'), c: ok(true) },
    });
    if (result.kind === 'ok') {
      expectType<{
        a: Result<number, never>;
        b: Result<never, string>;
        c: Result<boolean, never>;
      }>()(result.value);
      expect(Object.keys(result.value)).toEqual(['a', 'b', 'c']);
    }
  });

  const partitionRows: ReadonlyArray<{
    readonly name: string;
    readonly options: AllOptions;
  }> = [
    { name: 'concurrency 1', options: { concurrency: 1 } },
    { name: "concurrency 'unbounded'", options: { concurrency: 'unbounded' } },
  ];
  for (const row of partitionRows) {
    it(`[B-Effect-coreconc01-23] partition and validate recipes over allSettled keep input order: ${row.name}`, async () => {
      const results = valueOf(await run(allSettled([0, 1, 2, 3, 4, 5].map(numberOp), row.options)));
      const values: number[] = [];
      const failures: number[] = [];
      for (const r of results) {
        if (r.kind === 'ok') {
          values.push(r.value);
        } else if (r.kind === 'failure') {
          failures.push(r.error);
        }
      }
      expect(values).toEqual([1, 3, 5]);
      expect(failures).toEqual([0, 2, 4]);
    });
  }

  it('[B-Effect-coreconc01-23] all-success and all-failure partitions', async () => {
    const good = valueOf(await run(allSettled([1, 3, 5].map(numberOp))));
    expect(good).toEqual([ok(1), ok(3), ok(5)]);
    expect(good.filter((r) => r.kind !== 'ok')).toHaveLength(0);
    const bad = valueOf(await run(allSettled([0, 2, 4].map(numberOp))));
    expect(bad).toEqual([err(0), err(2), err(4)]);
    expect(bad.filter((r) => r.kind === 'ok')).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-23] allSettled with an empty input and with every shape', async () => {
    expect(await run(allSettled([]))).toEqual({ kind: 'ok', value: [] });
    expect(await run(allSettled({}))).toEqual({ kind: 'ok', value: {} });
    expect(await run(allSettled(new Set([returning(1)])))).toEqual({
      kind: 'ok',
      value: [ok(1)],
    });
  });

  it('[B-Effect-coreconc01-23] a defect still stops allSettled', async () => {
    const x = new Error('defect-x');
    const log: string[] = [];
    const started = await start(
      allSettled([returning(1), throwAfter10(x), lingering('3', log, [])]),
    );
    await started.clock.advance(10);
    const outcome = await started.pending;
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBe(x);
    expect(log).toContain('abort 3');
  });

  it('[B-Effect-coreconc01-23] a caller abort still stops allSettled', async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const started = await start(
      allSettled(['1', '2', '3'].map((label) => lingering(label, log, reasons))),
    );
    started.controller.abort('halt');
    const outcome = await started.pending;
    expect(reasons).toEqual(['halt', 'halt', 'halt']);
    expect(log.filter((entry) => entry.startsWith('clean '))).toHaveLength(3);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------------ invalid

  const invalidValues: ReadonlyArray<unknown> = [0, -1, 1.5, Number.NaN, 'x', Infinity];
  for (const value of invalidValues) {
    it(`[B-Effect-coreconc01-15] an invalid concurrency rejects with RangeError when the op runs: ${String(value)}`, async () => {
      const counter = { n: 0 };
      const options = { concurrency: value } as AllOptions;
      const o = all([counted(counter, 1), counted(counter, 2)], options);
      const outcome = await settledPlain(o);
      expect(outcome.kind).toBe('defect');
      expect(defectOf(outcome)).toBeInstanceOf(RangeError);
      expect(counter.n).toBe(0);
    });
  }

  it('[B-Effect-coreconc01-15] the same invalid values are rejected by allSettled', async () => {
    const counter = { n: 0 };
    const outcome = await settledPlain(allSettled([counted(counter, 1)], { concurrency: 0 }));
    expect(outcome.kind).toBe('defect');
    expect(defectOf(outcome)).toBeInstanceOf(RangeError);
    expect(counter.n).toBe(0);
  });

  it('[B-Effect-coreconc01-17] if one op fails the whole all fails with that failure', async () => {
    const bad = { code: 'bad' };
    const result = await run(all([returning(1), failing(bad)]));
    expect(result.kind).toBe('failure');
    expect(result.kind === 'failure' ? result.error : undefined).toBe(bad);
  });

  // ------------------------------------------------------------------ exceptional

  it("[B-Effect-coreconc01-16] caller abort aborts every running op with the caller's reason and awaits them", async () => {
    const log: string[] = [];
    const reasons: unknown[] = [];
    const children = ['1', '2', '3'].map((label) =>
      lingering(label, log, reasons, { cleanupMs: 20 }),
    );
    const started = await start(all(children));
    started.controller.abort('halt');
    await flush();
    expect(started.isDone()).toBe(false);
    await started.clock.advance(20);
    const outcome = await started.pending;
    expect(reasons).toEqual(['halt', 'halt', 'halt']);
    expect(log.filter((entry) => entry.startsWith('clean '))).toHaveLength(3);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it("[B-Effect-coreconc01-16] no abort listener is left on the caller's signal", async () => {
    const successSignal = new AbortController();
    const success = await settledPlain(all([returning(1), returning(2)]), {
      signal: successSignal.signal,
    });
    expect(success).toEqual({ kind: 'ok', value: [1, 2] });
    expect(abortListenerCount(successSignal.signal)).toBe(0);

    const failureSignal = new AbortController();
    const failed = await settledPlain(all([abortAware(), failing('boom')]), {
      signal: failureSignal.signal,
    });
    expect(failed).toEqual({ kind: 'failure', error: 'boom' });
    expect(abortListenerCount(failureSignal.signal)).toBe(0);

    const abortedRun = await start(all([abortAware(), abortAware()]));
    abortedRun.controller.abort('halt');
    expect(await abortedRun.pending).toEqual({
      kind: 'aborted',
      reason: 'halt',
    });
    expect(abortListenerCount(abortedRun.controller.signal)).toBe(0);

    const warnings: string[] = [];
    const onWarning = (warning: Error): void => {
      warnings.push(warning.name);
    };
    process.on('warning', onWarning);
    try {
      const longLived = new AbortController();
      for (let i = 0; i < 10_000; i += 1) {
        const result = await run(all([returning(i)]), {}, { signal: longLived.signal });
        if (result.kind !== 'ok' || result.value[0] !== i) {
          throw new Error(`run ${String(i)} did not produce its value`);
        }
      }
      expect(abortListenerCount(longLived.signal)).toBe(0);
      await flushAll();
      expect(warnings.filter((name) => name === 'MaxListenersExceededWarning')).toEqual([]);
    } finally {
      process.off('warning', onWarning);
    }
  });

  it('[B-Effect-coreconc01-17] building all runs nothing', async () => {
    const counters = [{ n: 0 }, { n: 0 }];
    const ops = counters.map((counter, i) => counted(counter, i));
    let pulled = 0;
    const generator = (function* (): Generator<Op<number>> {
      pulled += 1;
      yield returning(1);
    })();
    const o = all(ops);
    const fromGenerator = all(generator);
    const settledOp = allSettled(ops);
    expect(counters.map((c) => c.n)).toEqual([0, 0]);
    expect(pulled).toBe(0);
    expect(typeof o).toBe('function');
    expect(typeof fromGenerator).toBe('function');
    expect(typeof settledOp).toBe('function');
    expect(await run(o)).toEqual({ kind: 'ok', value: [0, 1] });
    expect(await run(o)).toEqual({ kind: 'ok', value: [0, 1] });
    expect(counters.map((c) => c.n)).toEqual([2, 2]);
  });
});

/** A defect thrown after 10 ms on the run clock. */
function throwAfter10(thrown: unknown): Op<never> {
  return op('all-1369')<never>(async (ctx: OpContext<never, object>) => {
    await ctx.sleep(10);
    return throwNow(thrown);
  });
}
