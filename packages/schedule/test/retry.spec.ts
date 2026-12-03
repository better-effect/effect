/*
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

Unit tests are generated from this BDD description.
*/
import { op, run, NamedError } from '@better-effect/core';
import type { Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { retry } from '../src/index.ts';
import { typeOnly } from './support/expect-type.ts';
import {
  blow,
  driven,
  failWith,
  flush,
  scripted,
  sequence,
  succeed,
  throwNow,
} from './support/ops.ts';

const LONG_RUN_TIMEOUT_MS = 20_000;
const REAL_SLEEP_SLACK_MS = 1;

interface Fail {
  readonly name: 'Fail';
  readonly n: number;
}
function fail(n: number): Fail {
  return { name: 'Fail', n };
}

interface Throttled {
  readonly name: 'Throttled';
  readonly retryAfter: unknown;
}
function throttled(retryAfter: unknown): Throttled {
  return { name: 'Throttled', retryAfter };
}

class SourceDown extends NamedError('SourceDown') {}
class Busy extends NamedError('Busy') {}
class Other extends NamedError('Other') {}
type Tagged3 = SourceDown | Busy | Other;

const pause = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** The shape the old record types and the new one both satisfy, so this spec names no type of `src`. */
interface Seen {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt?: number;
  readonly error?: unknown;
  readonly value?: unknown;
  random(): number;
}

/** Projects a decision record to its comparable parts (the random source is checked on its own). */
function project(info: Seen): Record<string, unknown> {
  return 'error' in info
    ? { attempt: info.attempt, elapsed: info.elapsed, error: info.error }
    : { attempt: info.attempt, elapsed: info.elapsed, value: info.value };
}

describe('schedule/retry', () => {
  it('[B-Effect-coreconc01-39] success on the first try runs the op once', async () => {
    const s = scripted(sequence([succeed(7)]));
    const outcome = await run(retry(s.op, { times: 10000 }));
    expect(outcome).toEqual({ kind: 'ok', value: 7 });
    expect(s.runs()).toBe(1);
  });

  it('[B-Effect-coreconc01-41] times counts retries, so 3 gives 4 attempts', async () => {
    const clock = fakeClock();
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const outcome = await driven(clock, run(retry(s.op, { times: 3, delay: 0 }), {}, { clock }));
    expect(s.runs()).toBe(4);
    expect(outcome).toEqual({ kind: 'failure', error: fail(4) });
  });

  it('[s2-only] times zero means a single attempt', async () => {
    const s = scripted(sequence([failWith(fail(1))]));
    const outcome = await run(retry(s.op, { times: 0 }));
    expect(s.runs()).toBe(1);
    expect(outcome).toEqual({ kind: 'failure', error: fail(1) });
  });

  it('[s2-only] invalid times is rejected before running', () => {
    const s = scripted(sequence([failWith(fail(1))]));
    expect(() => retry(s.op, { times: -1 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: Number.NaN })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1.5 })).toThrow(RangeError);
    expect(s.runs()).toBe(0);
  });

  it('[B-Effect-coreconc01-40] a failure predicate decides what to retry, up to the count limit', async () => {
    const plan = (attempt: number) =>
      attempt <= 10 ? failWith({ name: 'N' as const, n: 10 - attempt }) : succeed('done');
    const decide = (e: { readonly n: number }): boolean => e.n > 0;
    const clock = fakeClock();

    const open = scripted(plan);
    const first = await driven(
      clock,
      run(retry(open.op, { retryOnError: decide, policy: () => 0 }), {}, { clock }),
    );
    expect(open.runs()).toBe(10);
    expect(first).toEqual({ kind: 'failure', error: { name: 'N', n: 0 } });

    const capped = scripted(plan);
    const second = await driven(
      clock,
      run(retry(capped.op, { retryOnError: decide, times: 3, policy: () => 0 }), {}, { clock }),
    );
    expect(capped.runs()).toBe(4);
    expect(second).toEqual({ kind: 'failure', error: { name: 'N', n: 6 } });

    const asynchronous = scripted(plan);
    const third = await driven(
      clock,
      run(
        retry(asynchronous.op, {
          retryOnError: (e) => Promise.resolve(decide(e)),
          policy: () => 0,
        }),
        {},
        { clock },
      ),
    );
    expect(asynchronous.runs()).toBe(10);
    expect(third).toEqual({ kind: 'failure', error: { name: 'N', n: 0 } });
  });

  it('[B-Stream-coreconc04-59] tag filters retry only the named failures and cleanup finishes first', async () => {
    const attemptOp = (
      log: string[],
      plan: (n: number) => Tagged3 | undefined,
    ): Op<string, Tagged3> => {
      let started = 0;
      return op<{ errors: Tagged3 }>('attemptOp')(async (ctx) => {
        started += 1;
        const n = started;
        log.push(`start ${String(n)}`);
        try {
          const failure = plan(n);
          if (failure !== undefined) return ctx.fail(failure);
          return 'fine';
        } finally {
          await pause();
          log.push(`cleanup ${String(n)}`);
        }
      });
    };

    const log: string[] = [];
    const down = attemptOp(log, (n) => (n <= 2 ? new SourceDown() : undefined));
    const done = await run(retry(down, { times: 5, retryOnError: 'SourceDown' }));
    expect(done).toEqual({ kind: 'ok', value: 'fine' });
    expect(log).toEqual(['start 1', 'cleanup 1', 'start 2', 'cleanup 2', 'start 3', 'cleanup 3']);

    const busyLog: string[] = [];
    const busy = attemptOp(busyLog, (n) => (n === 1 ? new Busy() : undefined));
    const viaList = await run(retry(busy, { times: 5, retryOnError: ['SourceDown', 'Busy'] }));
    expect(viaList).toEqual({ kind: 'ok', value: 'fine' });
    expect(busyLog.filter((line) => line.startsWith('start'))).toHaveLength(2);

    const otherLog: string[] = [];
    const other = attemptOp(otherLog, () => new Other());
    const stopped = await run(retry(other, { times: 5, retryOnError: 'SourceDown' }));
    expect(stopped.kind).toBe('failure');
    expect(stopped.kind === 'failure' && stopped.error.name).toBe('Other');
    expect(otherLog.filter((line) => line.startsWith('start'))).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-42] a throwing predicate is a defect', async () => {
    const boom = new Error('predicate boom');
    const failing = scripted(sequence([failWith(fail(1))]));
    const thrown = await run(retry(failing.op, { times: 3, retryOnError: () => throwNow(boom) }));
    expect(failing.runs()).toBe(1);
    expect(thrown).toEqual({ kind: 'defect', defect: boom });
    expect(thrown.kind === 'defect' && thrown.defect).toBe(boom);

    const rejecting = scripted(sequence([failWith(fail(1))]));
    const rejected = await run(
      retry(rejecting.op, {
        times: 3,
        retryOnError: () => Promise.reject(boom),
      }),
    );
    expect(rejecting.runs()).toBe(1);
    expect(rejected.kind === 'defect' && rejected.defect).toBe(boom);

    const valueBoom = new Error('value predicate boom');
    const succeeding = scripted(sequence([succeed(1)]));
    const onValue = await run(
      retry(succeeding.op, { times: 3, retryIf: () => throwNow(valueBoom) }),
    );
    expect(succeeding.runs()).toBe(1);
    expect(onValue.kind === 'defect' && onValue.defect).toBe(valueBoom);
  });

  it('[B-Effect-coreconc01-38] defects are never retried', async () => {
    const kaboom = new Error('kaboom');
    const crashing = scripted(sequence([blow(kaboom)]));
    const outcome = await run(retry(crashing.op, { times: 5 }));
    expect(crashing.runs()).toBe(1);
    expect(outcome.kind === 'defect' && outcome.defect).toBe(kaboom);

    const cleanupError = new Error('cleanup failed');
    const typed = fail(1);
    let started = 0;
    const leaky = op<{ errors: Fail }>('leaky')(async (ctx) => {
      started += 1;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the guard exists for its dispose
      await using _guard = {
        [Symbol.asyncDispose]: () => {
          throw cleanupError;
        },
      };
      return ctx.fail(typed);
    });
    const second = await run(retry(leaky, { times: 5 }));
    expect(started).toBe(1);
    expect(second.kind).toBe('defect');
    expect(second.kind === 'defect' && second.defect).toBe(cleanupError);
    expect(second.kind === 'defect' ? second.errors : undefined).toEqual([typed]);
  });

  it('[B-Schedule-coreconc03-04] one retry with a fixed delay waits exactly that delay', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(fail(1))]));
    const pending = run(retry(s.op, { times: 1, delay: 1000 }), {}, { clock });
    await flush();
    expect(s.runs()).toBe(1);
    expect(clock.pending).toEqual([1000]);
    await clock.advance(999);
    expect(s.runs()).toBe(1);
    await clock.advance(1);
    expect(s.runs()).toBe(2);
    expect(await pending).toEqual({ kind: 'failure', error: fail(1) });
    expect(clock.pending).toEqual([]);
  });

  it('[B-Schedule-coreconc03-02] [regression] policy and onAttempt receive a full decision record', async () => {
    const F1 = fail(1);
    const F2 = fail(2);
    const F3 = fail(3);
    const clock = fakeClock();
    const randomSource = (): number => 0.42;
    const s = scripted<never, Fail>((attempt) => failWith([F1, F2, F3][attempt - 1] ?? F3));
    const records: Seen[] = [];
    const seen: Seen[] = [];
    const pending = run(
      retry(s.op, {
        times: 2,
        policy: (info) => {
          records.push(info);
          return 250;
        },
        onAttempt: (info) => {
          seen.push(info);
        },
      }),
      {},
      { clock, random: randomSource },
    );
    await flush();
    await clock.advance(250);
    await clock.advance(250);
    expect(await pending).toEqual({ kind: 'failure', error: F3 });
    expect(records.map(project)).toEqual([
      { attempt: 1, elapsed: 0, error: F1 },
      { attempt: 2, elapsed: 250, error: F2 },
    ]);
    for (const record of records) expect(record.random()).toBe(0.42);
    expect(seen.map(project)).toEqual(records.map(project));

    const valueClock = fakeClock();
    const values = scripted(sequence([succeed('first'), succeed('second')]));
    const valueRecords: Seen[] = [];
    const valuePending = run(
      retry(values.op, {
        times: 1,
        retryIf: (value) => value === 'first',
        policy: (info) => {
          valueRecords.push(info);
          return 5;
        },
      }),
      {},
      { clock: valueClock },
    );
    await flush();
    await valueClock.advance(5);
    expect(await valuePending).toEqual({ kind: 'ok', value: 'second' });
    expect(valueRecords.map(project)).toEqual([{ attempt: 1, elapsed: 0, value: 'first' }]);
    expect('error' in (valueRecords[0] ?? {})).toBe(false);
  });

  it('[schedule-policy-info:1] startedAt is the clock reading when the first run starts and does not move', async () => {
    const clock = fakeClock({ now: 5_000 });
    let release = (): void => {
      throw new Error('the gate is not ready');
    };
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started = 0;
    const gated = op<{ errors: Fail }>('gated')(async (ctx) => {
      started += 1;
      const attempt = started;
      if (attempt === 1) await gate;
      return ctx.fail(fail(attempt));
    });
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 250;
    };
    const pending = run(retry(gated, { times: 2, policy }), {}, { clock });
    await flush();
    await clock.advance(40);
    release();
    await flush();
    await clock.advance(250);
    await clock.advance(250);
    expect(await pending).toEqual({ kind: 'failure', error: fail(3) });
    expect(records.map((info) => [info.attempt, info.elapsed, info.startedAt])).toEqual([
      [1, 40, 5_000],
      [2, 290, 5_000],
    ]);
  });

  it('[schedule-policy-info:2] [regression] each record retry builds has the failure or the value, never both', async () => {
    const records: Seen[] = [];
    const policy = (info: Seen): number => {
      records.push(info);
      return 0;
    };
    const failing = scripted(sequence([failWith(fail(1)), succeed('done')]));
    expect(await run(retry(failing.op, { times: 1, policy }))).toEqual({
      kind: 'ok',
      value: 'done',
    });
    const valued = scripted(sequence([succeed('first'), succeed('second')]));
    const retryIf = (value: string): boolean => value === 'first';
    expect(await run(retry(valued.op, { times: 1, retryIf, policy }))).toEqual({
      kind: 'ok',
      value: 'second',
    });
    expect(records.map((info) => ['error' in info, 'value' in info])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('[schedule-policy-info:3] [regression] a throwing policy is a defect after one run', async () => {
    const broken = new Error('policy broke');
    const seen: Seen[] = [];
    const failing = scripted(sequence([failWith(fail(1))]));
    const outcome = await run(
      retry(failing.op, {
        times: 3,
        policy: () => throwNow(broken),
        onAttempt: (info) => {
          seen.push(info);
        },
      }),
    );
    expect(failing.runs()).toBe(1);
    expect(seen).toHaveLength(1);
    expect(outcome).toEqual({ kind: 'defect', defect: broken });
  });

  it('[B-Schedule-coreconc03-06] [regression] count limit and elapsed limit, whichever first, inclusive', async () => {
    const clock = fakeClock();
    const counted = scripted(sequence([failWith(fail(1))]));
    await driven(clock, run(retry(counted.op, { times: 2, delay: 0 }), {}, { clock }));
    expect(counted.runs()).toBe(3);

    const within = (elapsedLog: number[]) => (info: Seen) => {
      elapsedLog.push(info.elapsed);
      return info.elapsed <= 1000 ? 500 : undefined;
    };

    const inclusive = fakeClock();
    const atLimit = scripted(sequence([failWith(fail(1))]));
    const atLog: number[] = [];
    const atPending = run(retry(atLimit.op, { policy: within(atLog) }), {}, { clock: inclusive });
    await flush();
    await inclusive.advance(500);
    await inclusive.advance(500);
    await inclusive.advance(500);
    await atPending;
    expect(atLog).toEqual([0, 500, 1000, 1500]);
    expect(atLimit.runs()).toBe(4);

    const beyond = fakeClock();
    const slowThird = scripted(
      sequence([failWith(fail(1)), failWith(fail(2)), failWith(fail(3), 1)]),
    );
    const beyondLog: number[] = [];
    const beyondPending = run(
      retry(slowThird.op, { policy: within(beyondLog) }),
      {},
      { clock: beyond },
    );
    await flush();
    await beyond.advance(500);
    await beyond.advance(500);
    await beyond.advance(1);
    await beyondPending;
    expect(beyondLog).toEqual([0, 500, 1001]);
    expect(slowThird.runs()).toBe(3);

    const mixed = fakeClock();
    const capped = scripted(sequence([failWith(fail(1))]));
    const cappedPending = run(
      retry(capped.op, {
        times: 1,
        policy: (info) => (info.elapsed <= 3_600_000 ? 10 : undefined),
      }),
      {},
      { clock: mixed },
    );
    await driven(mixed, cappedPending, 10);
    expect(capped.runs()).toBe(2);

    const unlimited = fakeClock();
    const thirty = scripted(sequence([failWith(fail(1))]));
    await driven(
      unlimited,
      run(
        retry(thirty.op, {
          policy: (info) => (info.attempt < 30 ? 0 : undefined),
        }),
        {},
        { clock: unlimited },
      ),
    );
    expect(thirty.runs()).toBe(30);
  });

  it('[new] no default times and no default wait (supersedes the PT-20 jittered default)', async () => {
    const s = scripted(sequence([failWith(fail(1))]));
    typeOnly(() => {
      // @ts-expect-error -- options are required
      retry(s.op);
      // @ts-expect-error -- `times` or `policy` is required
      retry(s.op, {});
      // @ts-expect-error -- a filter alone is not a limit
      retry(s.op, { retryOnError: 'Fail' });
    });
    expect(typeof retry(s.op, { times: 1 })).toBe('function');
    const exported = Object.keys(await import('../src/index.ts'));
    expect(exported).not.toContain('DEFAULT_RETRY_TIMES');
    expect(exported).not.toContain('DEFAULT_RETRY_POLICY');
  });

  it('[B-Effect-coreconc01-41] times counts extra tries and no time passes between them', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(fail(1)), failWith(fail(2)), succeed(9)]));
    const outcome = await run(retry(s.op, { times: 2 }), {}, { clock });
    expect(s.runs()).toBe(3);
    expect(outcome).toEqual({ kind: 'ok', value: 9 });
    expect(clock.now()).toBe(0);
    expect(clock.pending).toEqual([]);
  });

  it('[new] a retry that succeeds early does not use the rest of the budget', async () => {
    const s = scripted(sequence([failWith(fail(1)), succeed('yes')]));
    const outcome = await run(retry(s.op, { times: 5 }));
    expect(s.runs()).toBe(2);
    expect(outcome.kind).toBe('ok');
  });

  it('[new] a delay waits on the run clock before each retry', async () => {
    const clock = fakeClock();
    const s = scripted<never, Fail>((attempt) => failWith(fail(attempt)));
    const pending = run(retry(s.op, { times: 2, delay: 250 }), {}, { clock });
    await flush();
    expect(clock.pending).toEqual([250]);
    expect(s.runs()).toBe(1);
    await clock.advance(250);
    expect(s.runs()).toBe(2);
    expect(clock.pending).toEqual([500]);
    await clock.advance(250);
    expect(s.runs()).toBe(3);
    expect(await pending).toEqual({ kind: 'failure', error: fail(3) });
  });

  it('[new] a failure carrying retryAfter sets the next wait', async () => {
    const clock = fakeClock();
    const s = scripted(sequence([failWith(throttled(1200)), succeed('through')]));
    const pending = run(retry(s.op, { times: 1, delay: 250 }), {}, { clock });
    await flush();
    expect(clock.pending).toEqual([1200]);
    expect(s.runs()).toBe(1);
    await clock.advance(1199);
    expect(s.runs()).toBe(1);
    await clock.advance(1);
    expect(s.runs()).toBe(2);
    expect(await pending).toEqual({ kind: 'ok', value: 'through' });

    const firstWait = async (
      retryAfter: unknown,
      options: { readonly delay?: number },
    ): Promise<{
      readonly waits: readonly number[];
      readonly runs: number;
    }> => {
      const c = fakeClock();
      const target = scripted(sequence([failWith(throttled(retryAfter)), succeed('through')]));
      const work = run(retry(target.op, { times: 1, ...options }), {}, { clock: c });
      await flush();
      const waits = [...c.pending];
      const runs = target.runs();
      await driven(c, work, 100_000);
      return { waits, runs };
    };
    expect((await firstWait(1200.2, { delay: 250 })).waits).toEqual([1201]);
    expect((await firstWait('soon', { delay: 250 })).waits).toEqual([250]);
    expect((await firstWait(-5, { delay: 250 })).waits).toEqual([250]);
    expect((await firstWait(Number.NaN, { delay: 250 })).waits).toEqual([250]);
    expect(await firstWait(1200, {})).toEqual({ waits: [1200], runs: 1 });
  });

  it("[new] a policy's wait gives way to a longer retryAfter", async () => {
    const clock = fakeClock();
    const s = scripted(
      sequence<string, Throttled>([
        failWith(throttled(700)),
        failWith(throttled(undefined)),
        succeed('through'),
      ]),
    );
    const pending = run(retry(s.op, { times: 2, policy: () => 100 }), {}, { clock });
    await flush();
    expect(clock.pending).toEqual([700]);
    await clock.advance(700);
    expect(clock.pending).toEqual([800]);
    await clock.advance(100);
    expect(await pending).toEqual({ kind: 'ok', value: 'through' });
  });

  it('[new] every attempt runs a fresh body', async () => {
    const seen: number[] = [];
    const fresh = op<{ errors: Fail }>('fresh')((ctx) => {
      let counter = 0;
      counter += 1;
      seen.push(counter);
      return ctx.fail(fail(counter));
    });
    const outcome = await run(retry(fresh, { times: 2 }));
    expect(seen).toEqual([1, 1, 1]);
    expect(outcome).toEqual({ kind: 'failure', error: fail(1) });
  });

  it('[new] the last ok value when retryIf still matches', async () => {
    const produced: { readonly ready: boolean; readonly n: number }[] = [];
    const s = scripted<{ readonly ready: boolean; readonly n: number }, never>((attempt) => {
      const value = { ready: false, n: attempt };
      produced.push(value);
      return succeed(value);
    });
    const outcome = await run(retry(s.op, { times: 2, retryIf: (v) => !v.ready }));
    expect(s.runs()).toBe(3);
    expect(outcome.kind).toBe('ok');
    expect(outcome.kind === 'ok' && outcome.value).toBe(produced[2]);
  });

  it('[new] invalid delay and options are rejected before running', () => {
    const s = scripted(sequence([failWith(fail(1))]));
    expect(() => retry(s.op, { times: 1, delay: -1 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1, delay: Number.NaN })).toThrow(RangeError);
    expect(() => retry(s.op, { times: 1, delay: 1.5 })).toThrow(RangeError);
    expect(() => retry(s.op, { times: Number.POSITIVE_INFINITY })).toThrow(RangeError);
    expect(() => retry(s.op, { policy: () => 0 })).not.toThrow();
    expect(s.runs()).toBe(0);
  });

  it('[new] an aborted attempt is not retried', async () => {
    const controller = new AbortController();
    let started = 0;
    const stopping = op('stopping')<never>(async (ctx) => {
      started += 1;
      controller.abort('stop');
      await ctx.sleep(60_000);
      return throwNow(new Error('unreachable'));
    });
    const outcome = await run(retry(stopping, { times: 3 }), {}, { signal: controller.signal });
    expect(started).toBe(1);
    expect(outcome).toEqual({ kind: 'aborted', reason: 'stop' });
  });

  describe('router delivery shapes', () => {
    interface Sent {
      readonly status: number;
      readonly retryable: boolean;
    }
    const BAD: Sent = { status: 502, retryable: true };
    const GOOD: Sent = { status: 200, retryable: false };

    it('[pr55] retry on an outcome value (PR 55 router delivery)', async () => {
      const clock = fakeClock();
      const s = scripted(sequence([succeed(BAD), succeed(GOOD)]));
      const pending = run(
        retry(s.op, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      await driven(clock, pending, 250);
      expect(s.runs()).toBe(2);
      expect(await pending).toEqual({ kind: 'ok', value: GOOD });

      const both = scripted(sequence([succeed(BAD), succeed({ status: 503, retryable: true })]));
      const second = await driven(
        clock,
        run(retry(both.op, { times: 1, delay: 250, retryIf: (o) => o.retryable }), {}, { clock }),
        250,
      );
      expect(both.runs()).toBe(2);
      expect(second).toEqual({
        kind: 'ok',
        value: { status: 503, retryable: true },
      });

      typeOnly(() => {
        const typed: Op<Sent> = retry(s.op, { times: 1 });
        return typed;
      });
    });

    it('[pr55] the time budget is checked inside the attempt', async () => {
      const clock = fakeClock({ now: 0 });
      const DEADLINE = 400;
      const MIN_LEFT = 250;
      let sends = 0;
      const attempt = op('attempt')(async (
        ctx,
      ): Promise<{ status: number; retryable: boolean; error?: string }> => {
        await Promise.resolve();
        if (DEADLINE - ctx.now() < MIN_LEFT)
          return { status: 0, retryable: false, error: 'budget' };
        sends += 1;
        return { status: 502, retryable: true };
      });
      const pending = run(
        retry(attempt, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      await flush();
      expect(sends).toBe(1);
      expect(clock.pending).toEqual([250]);
      await clock.advance(250);
      expect(await pending).toEqual({
        kind: 'ok',
        value: { status: 0, retryable: false, error: 'budget' },
      });
      expect(sends).toBe(1);
    });

    it('[pr55] real sleep with a pinned wall clock', async () => {
      const NOW = Date.UTC(2026, 0, 1);
      const clock = fakeClock({ now: NOW, sleep: 'real' });
      const marks: { readonly at: number; readonly wall: number }[] = [];
      let sends = 0;
      const attempt = op('attempt')(async (ctx): Promise<Sent> => {
        await Promise.resolve();
        sends += 1;
        marks.push({ at: performance.now(), wall: ctx.now() });
        return sends === 1 ? BAD : GOOD;
      });
      const outcome = await run(
        retry(attempt, { times: 1, delay: 250, retryIf: (o) => o.retryable }),
        {},
        { clock },
      );
      expect(outcome).toEqual({ kind: 'ok', value: GOOD });
      expect(marks).toHaveLength(2);
      expect((marks[1]?.at ?? 0) - (marks[0]?.at ?? 0)).toBeGreaterThanOrEqual(
        250 - REAL_SLEEP_SLACK_MS,
      );
      expect(marks.map((m) => m.wall)).toEqual([NOW, NOW]);
    });

    it('[B-Effect-coreconc01-38] router delivery retries only the retryable failure once with a 250 ms wait', async () => {
      class RetryableOutcome extends NamedError('RetryableOutcome') {}
      class PermanentOutcome extends NamedError('PermanentOutcome') {}
      type Delivery = RetryableOutcome | PermanentOutcome;
      const options = {
        times: 1,
        delay: 250,
        retryOnError: 'RetryableOutcome',
      } as const;

      const clock = fakeClock();
      const flaky = scripted<string, Delivery>((n) =>
        n === 1 ? failWith(new RetryableOutcome()) : succeed('sent'),
      );
      const first = run(retry(flaky.op, options), {}, { clock });
      await flush();
      expect(flaky.runs()).toBe(1);
      expect(clock.pending).toEqual([250]);
      await clock.advance(250);
      expect(flaky.runs()).toBe(2);
      expect(await first).toEqual({ kind: 'ok', value: 'sent' });

      const permanentClock = fakeClock();
      const permanent = scripted<string, Delivery>(() => failWith(new PermanentOutcome()));
      const second = await run(retry(permanent.op, options), {}, { clock: permanentClock });
      expect(permanent.runs()).toBe(1);
      expect(permanentClock.pending).toEqual([]);
      expect(second.kind === 'failure' && second.error.name).toBe('PermanentOutcome');

      const repeatClock = fakeClock();
      const repeating = scripted<string, Delivery>(() => failWith(new RetryableOutcome()));
      const third = run(retry(repeating.op, options), {}, { clock: repeatClock });
      await flush();
      await repeatClock.advance(250);
      const last: Result<string, Delivery> = await third;
      expect(repeating.runs()).toBe(2);
      expect(last.kind === 'failure' && last.error.name).toBe('RetryableOutcome');
    });
  });

  it('[s2-only] abort while waiting between attempts', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const s = scripted(sequence([failWith(fail(1))]));
    const pending = run(
      retry(s.op, { times: 5, delay: 1000 }),
      {},
      { clock, signal: controller.signal },
    );
    await flush();
    expect(clock.pending).toEqual([1000]);
    controller.abort('halt');
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
    expect(clock.pending).toEqual([]);
    expect(s.runs()).toBe(1);
  });

  it(
    '[B-Channel-coreconc01-01] long retry runs stay linear in cost',
    async () => {
      const clock = fakeClock();
      const controller = new AbortController();
      const { signal } = controller;
      let adds = 0;
      let removes = 0;
      const add = signal.addEventListener.bind(signal);
      const remove = signal.removeEventListener.bind(signal);
      Object.defineProperty(signal, 'addEventListener', {
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | AddEventListenerOptions,
        ) => {
          if (type === 'abort') adds += 1;
          add(type, listener, options);
        },
      });
      Object.defineProperty(signal, 'removeEventListener', {
        value: (
          type: string,
          listener: EventListenerOrEventListenerObject,
          options?: boolean | EventListenerOptions,
        ) => {
          if (type === 'abort') removes += 1;
          remove(type, listener, options);
        },
      });
      const LIMIT = 2000;
      const s = scripted((n) => (n <= LIMIT ? failWith(fail(n)) : succeed('finally')));
      const outcome = await driven(
        clock,
        run(retry(s.op, { times: LIMIT, delay: 0 }), {}, { clock, signal }),
      );
      expect(outcome).toEqual({ kind: 'ok', value: 'finally' });
      expect(adds - removes).toBe(0);
    },
    LONG_RUN_TIMEOUT_MS,
  );

  it('[s2-only] typing of retry', () => {
    const s = scripted(sequence([failWith(new SourceDown() as SourceDown | Busy)]));
    typeOnly(() => {
      const same: Op<never, SourceDown | Busy> = retry(s.op, { times: 1 });
      // @ts-expect-error -- 'Missing' is not a tag of the op's failure type
      retry(s.op, { times: 1, retryOnError: 'Missing' });
      return same;
    });
    expect(typeof retry(s.op, { times: 1, retryOnError: 'Busy' })).toBe('function');
  });
});
