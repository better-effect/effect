/*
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
Type scenarios (the option forms and the compile errors) are in test/typetest-airlock-retry.ts.
*/
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import type { Result } from '../src/result.ts';
import { run } from '../src/run.ts';
import type { Op, RunContext } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import type { ManualClock } from './support/manual-clock.ts';
import { defectOf, failureOf, flush, reasonOf, spy, untilAborted } from './support/ops.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {
  readonly transient = true as const;
}
class Refused extends NamedError('Refused')<{ cause: unknown }> {
  readonly transient = false as const;
}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class Throttled extends NamedError('Throttled')<{ cause: unknown; retryAfter: number }> {
  readonly transient = true as const;
}

type Failure = ConnectionLost | Refused | QueryFailed;

const TIMES_MESSAGE = 'airlock: times must be a count';
const DELAY_MESSAGE = 'airlock: delay must be whole milliseconds';
const SPACING_MESSAGE = 'airlock: give delay or policy, not both';
const POLICY_MESSAGE = 'airlock: policy must return milliseconds of 0 or more, or undefined';
/** Longer than every wait of a scenario together. */
const ALL_WAITS = 10_000;

function failureFor(thrown: unknown): Failure {
  const message = thrown instanceof Error ? thrown.message : '';
  if (message === 'refused') return new Refused({ cause: thrown });
  if (message === 'bad') return new QueryFailed({ cause: thrown });
  return new ConnectionLost({ cause: thrown });
}

function classifier(): {
  readonly made: Failure[];
  readonly classify: (thrown: unknown) => Failure;
} {
  const made: Failure[] = [];
  return {
    made,
    classify: (thrown) => {
      const error = failureFor(thrown);
      made.push(error);
      return error;
    },
  };
}

/** A call whose first `failing` tries reject with `message` and then resolve `value`; `at` holds each start. */
function flaky(clock: ManualClock, failing: number, value = 0, message = 'lost') {
  const at: number[] = [];
  const call = (): Promise<number> => {
    at.push(clock.monotonic());
    return at.length > failing ? Promise.resolve(value) : Promise.reject(new Error(message));
  };
  return { at, call };
}

const always = Number.POSITIVE_INFINITY;
const half = (): number => 0.5;

function start<A, E>(
  target: Op<A, E>,
  clock: ManualClock,
  random: () => number = half,
  signal?: AbortSignal,
): Promise<Result<A, E>> {
  const ctx: RunContext = signal === undefined ? { clock, random } : { clock, random, signal };
  return run(target, {}, ctx);
}

/** Starts the op, lets every wait pass and gives the outcome. */
async function finish<A, E>(
  target: Op<A, E>,
  clock: ManualClock,
  random: () => number = half,
): Promise<Result<A, E>> {
  const pending = start(target, clock, random);
  await clock.advance(ALL_WAITS);
  return pending;
}

function expectRange(make: () => unknown, message: string): void {
  expect(make).toThrow(RangeError);
  expect(make).toThrow(message);
}

const thenableOf = (answer: boolean): PromiseLike<boolean> => ({
  // oxlint-disable-next-line unicorn/no-thenable -- the scenario needs a hand-made thenable
  then: (onFulfilled, onRejected) => Promise.resolve(answer).then(onFulfilled, onRejected),
});

const LATER_ANSWERS: ReadonlyArray<readonly [string, (answer: boolean) => PromiseLike<boolean>]> = [
  ['a promise', (answer) => Promise.resolve(answer)],
  ['a thenable that is no promise', thenableOf],
];

const TAG_OPTIONS: ReadonlyArray<
  readonly [string, 'QueryFailed' | readonly ('QueryFailed' | 'Refused')[]]
> = [
  ["'QueryFailed'", 'QueryFailed'],
  ["['QueryFailed', 'Refused']", ['QueryFailed', 'Refused']],
];

const COUNTED_POLICIES = [
  { times: undefined, failing: always, calls: 4, ok: false },
  { times: 2, failing: always, calls: 3, ok: false },
  { times: 6, failing: 5, calls: 6, ok: true },
] as const;

const HINTS = [
  { planned: 'default backoff', delay: undefined, retryAfter: 70.2, second: 71 },
  { planned: 'default backoff', delay: undefined, retryAfter: 10, second: 50 },
  { planned: 'delay 30', delay: 30, retryAfter: 70.2, second: 71 },
  { planned: 'delay 30', delay: 30, retryAfter: 0, second: 30 },
] as const;

const throttled =
  (retryAfter: number, made: Throttled[] = []) =>
  (thrown: unknown): Throttled => {
    const error = new Throttled({ cause: thrown, retryAfter });
    made.push(error);
    return error;
  };

const FAILING_CALLBACKS: ReadonlyArray<
  readonly [string, (classify: (thrown: unknown) => Failure, k: Error) => Airlock<Failure>]
> = [
  [
    'a predicate that throws',
    (classify, k) =>
      airlock({
        classify,
        retryOnError: () => {
          throw k;
        },
      }),
  ],
  [
    'a predicate that rejects',
    (classify, k) => airlock({ classify, retryOnError: () => Promise.reject(k) }),
  ],
  [
    'a policy that throws',
    (classify, k) =>
      airlock({
        classify,
        policy: () => {
          throw k;
        },
      }),
  ],
];

describe('core/airlock-retry: default retry', () => {
  it('[AR-01] a transient failure is tried again with the default backoff until the tries are used up', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify })(call), clock);
    await clock.advance(ALL_WAITS);
    expect(at).toEqual([0, 50, 150, 350]);
    expect(made).toHaveLength(4);
    expect(failureOf(outcome)).toBe(made[3]);
  });

  it('[AR-02] a retry that succeeds ends ok and classify ran once per failed try', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, 2, 9);
    const outcome = await finish(airlock({ classify })(call), clock);
    expect(outcome).toEqual({ kind: 'ok', value: 9 });
    expect(at).toHaveLength(3);
    expect(made).toHaveLength(2);
  });

  it.each(['refused', 'bad'])(
    '[AR-03] [regression] a failure that is not flagged transient is not tried again (%s)',
    async (message) => {
      const clock = manualClock();
      const { classify, made } = classifier();
      const { at, call } = flaky(clock, always, 0, message);
      const outcome = await finish(airlock({ classify })(call), clock);
      expect(at).toHaveLength(1);
      expect(failureOf(outcome)).toBe(made[0]);
    },
  );

  it('[AR-04] the named defaults have unit-free names', async () => {
    const module: object = await import('../src/airlock.ts');
    const names = [
      'AIRLOCK_RETRY_TIMES',
      'AIRLOCK_RETRY_BASE',
      'AIRLOCK_RETRY_FACTOR',
      'AIRLOCK_RETRY_MAX_DELAY',
    ];
    expect(names.map((name): unknown => Reflect.get(module, name))).toEqual([3, 100, 2, 2000]);
    expect(Object.keys(module)).not.toContain('AIRLOCK_RETRY_BASE_MS');
    expect(Object.keys(module)).not.toContain('AIRLOCK_RETRY_MAX_DELAY_MS');
  });
});

describe('core/airlock-retry: retryOnError', () => {
  it('[AR-05] [regression] retryOnError false makes one call and reads no random number', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const random = spy(half);
    const outcome = await finish(
      airlock({ classify, retryOnError: false })(call),
      clock,
      random.fn,
    );
    expect(at).toHaveLength(1);
    expect(failureOf(outcome)).toBe(made[0]);
    expect(random.calls).toHaveLength(0);
  });

  it('[AR-06] a predicate decides and receives the classified object', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, 1, 4, 'bad');
    const predicate = spy((failure: Failure) => failure.name === 'QueryFailed');
    const outcome = await finish(airlock({ classify, retryOnError: predicate.fn })(call), clock);
    expect(outcome).toEqual({ kind: 'ok', value: 4 });
    expect(at).toHaveLength(2);
    expect(predicate.calls).toHaveLength(1);
    expect(predicate.calls[0]?.[0]).toBe(made[0]);
  });

  it('[AR-07] [regression] a predicate that says no beats the transient flag', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify, retryOnError: () => false })(call), clock);
    expect(at).toHaveLength(1);
    expect(failureOf(outcome)).toBe(made[0]);
  });

  it.each(LATER_ANSWERS)(
    '[AR-08] an answer that arrives later is awaited (%s)',
    async (_kind, answer) => {
      const clock = manualClock();
      const { classify, made } = classifier();
      const { at, call } = flaky(clock, always, 0, 'bad');
      let asked = 0;
      const retryOnError = (): PromiseLike<boolean> => answer(asked++ === 0);
      const outcome = await finish(airlock({ classify, retryOnError })(call), clock);
      expect(at).toHaveLength(2);
      expect(failureOf(outcome)).toBe(made[1]);
    },
  );

  it.each(TAG_OPTIONS)(
    '[AR-09] a tag or a list of tags picks the failures and replaces the default (%s)',
    async (_label, retryOnError) => {
      const clock = manualClock();
      const { classify } = classifier();
      const target = airlock({ classify, retryOnError });
      const picked = flaky(clock, 1, 1, 'bad');
      expect(await finish(target(picked.call), clock)).toEqual({ kind: 'ok', value: 1 });
      expect(picked.at).toHaveLength(2);
      const flagged = flaky(clock, always);
      expect((await finish(target(flagged.call), clock)).kind).toBe('failure');
      expect(flagged.at).toHaveLength(1);
    },
  );
});

describe('core/airlock-retry: policy fields', () => {
  it('[AR-10] times bounds the extra tries', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify, times: 1 })(call), clock);
    expect(at).toHaveLength(2);
    expect(failureOf(outcome)).toBe(made[1]);
  });

  it('[AR-11] [regression] times 0 makes one call and ends with a typed failure', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify, times: 0 })(call), clock);
    expect(at).toHaveLength(1);
    expect(failureOf(outcome)).toBe(made[0]);
  });

  it('[AR-12] a fixed delay spaces the tries and reads no random number', async () => {
    const clock = manualClock();
    const { classify } = classifier();
    const { at, call } = flaky(clock, always);
    const random = spy(half);
    await finish(airlock({ classify, delay: 30 })(call), clock, random.fn);
    expect(at).toEqual([0, 30, 60, 90]);
    expect(random.calls).toHaveLength(0);
  });

  it('[AR-13] a policy chooses each wait, reads a record of the run and can stop it', async () => {
    const clock = manualClock(500);
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const records: {
      attempt: number;
      startedAt: number;
      elapsed: number;
      error: unknown;
      random: number;
    }[] = [];
    const target = airlock({
      classify,
      policy: (info) => {
        const { attempt, startedAt, elapsed, error } = info;
        records.push({ attempt, startedAt, elapsed, error, random: info.random() });
        return attempt < 3 ? attempt * 10 : undefined;
      },
    });
    const pending = start(target(call), clock);
    await clock.advance(15);
    clock.setWall(100);
    await clock.advance(ALL_WAITS);
    expect(failureOf(await pending)).toBe(made[2]);
    expect(at).toEqual([0, 10, 30]);
    expect(records.map((record) => record.attempt)).toEqual([1, 2, 3]);
    expect(records.map((record) => record.startedAt)).toEqual([500, 500, 500]);
    expect(records.map((record) => record.elapsed)).toEqual([0, 10, 30]);
    expect(records.map((record) => record.random)).toEqual([0.5, 0.5, 0.5]);
    records.forEach((record, index) => {
      expect(record.error).toBe(made[index]);
    });
  });

  it.each(COUNTED_POLICIES)(
    '[AR-14] the count bounds a policy too (times $times, $calls calls)',
    async ({ times, failing, calls, ok }) => {
      const clock = manualClock();
      const { classify, made } = classifier();
      const { at, call } = flaky(clock, failing, 7);
      const options = { classify, policy: () => 5, ...(times === undefined ? {} : { times }) };
      const outcome = await finish(airlock(options)(call), clock);
      expect(at).toHaveLength(calls);
      expect(outcome).toEqual(
        ok ? { kind: 'ok', value: 7 } : { kind: 'failure', error: made.at(-1) },
      );
    },
  );

  it.each(HINTS)(
    '[AR-15] a retryAfter hint never shortens the wait ($planned, hint $retryAfter)',
    async ({ delay, retryAfter, second }) => {
      const clock = manualClock();
      const { at, call } = flaky(clock, 1, 1);
      const classify = throttled(retryAfter);
      const options = { classify, ...(delay === undefined ? {} : { delay }) };
      expect(await finish(airlock(options)(call), clock)).toEqual({ kind: 'ok', value: 1 });
      expect(at).toEqual([0, second]);
    },
  );

  it('[AR-16] a policy result is rounded up and 0 means no wait', async () => {
    const clock = manualClock();
    const { classify } = classifier();
    const { at, call } = flaky(clock, 2, 1);
    const target = airlock({ classify, policy: (info) => (info.attempt === 1 ? 2.1 : 0) });
    expect(await finish(target(call), clock)).toEqual({ kind: 'ok', value: 1 });
    expect(at).toEqual([0, 3, 3]);
  });

  it.each([-5, Number.NaN, Number.POSITIVE_INFINITY])(
    '[AR-16a] an unusable policy result is a defect, whatever the hint says (%s)',
    async (result) => {
      const clock = manualClock();
      const made: Throttled[] = [];
      const classify = throttled(40, made);
      const refused = flaky(clock, always);
      const outcome = await start(airlock({ classify, policy: () => result })(refused.call), clock);
      const defect = defectOf(outcome);
      expect(defect).toBeInstanceOf(RangeError);
      expect(defect).toHaveProperty('message', POLICY_MESSAGE);
      expect(refused.at).toHaveLength(1);
      expect(clock.pending()).toBe(0);
      const stopped = flaky(clock, always);
      const target = airlock({ classify, policy: () => undefined });
      expect(failureOf(await start(target(stopped.call), clock))).toBe(made[1]);
      expect(stopped.at).toHaveLength(1);
    },
  );
});

describe('core/airlock-retry: invalid input', () => {
  it.each([-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    '[AR-17] an invalid times is rejected when the airlock is created (%s)',
    (times) => {
      const { classify } = classifier();
      expectRange(() => airlock({ classify, times }), TIMES_MESSAGE);
      expectRange(() => airlock({ classify, times, retryOnError: false }), TIMES_MESSAGE);
      expectRange(() => airlock({ classify, times, policy: () => 1 }), TIMES_MESSAGE);
    },
  );

  it('[AR-17a] [regression] the largest safe integer is a valid times', async () => {
    const clock = manualClock();
    const { classify } = classifier();
    const { at, call } = flaky(clock, 0, 1);
    const target = airlock({ classify, times: Number.MAX_SAFE_INTEGER });
    expect(await finish(target(call), clock)).toEqual({ kind: 'ok', value: 1 });
    expect(at).toHaveLength(1);
  });

  it.each([-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY])(
    '[AR-18] an invalid delay is rejected when the airlock is created (%s)',
    (delay) => {
      const { classify } = classifier();
      expectRange(() => airlock({ classify, delay }), DELAY_MESSAGE);
    },
  );

  it('[AR-18a] delay and policy together are rejected for a caller without types', () => {
    const { classify } = classifier();
    const policy = spy(() => 1);
    const untyped: unknown = { classify, delay: 5, policy: policy.fn };
    expectRange((): unknown => Reflect.apply(airlock, undefined, [untyped]), SPACING_MESSAGE);
    expect(policy.calls).toHaveLength(0);
  });

  it.each(FAILING_CALLBACKS)(
    '[AR-19] a callback of the caller that fails ends the op as a defect (%s)',
    async (_label, make) => {
      const clock = manualClock();
      const { classify } = classifier();
      const { at, call } = flaky(clock, always);
      const k = new Error('callback broke');
      const outcome = await finish(make(classify, k)(call), clock);
      expect(defectOf(outcome)).toBe(k);
      expect(at).toHaveLength(1);
    },
  );

  it('[AR-20] a classify that throws on a later try ends the op as a defect', async () => {
    const clock = manualClock();
    const k = new Error('classify broke');
    const { at, call } = flaky(clock, always);
    let asked = 0;
    const classify = (thrown: unknown): ConnectionLost => {
      if (asked++ > 0) {
        throw k;
      }
      return new ConnectionLost({ cause: thrown });
    };
    const outcome = await finish(airlock({ classify })(call), clock);
    expect(defectOf(outcome)).toBe(k);
    expect(at).toHaveLength(2);
  });
});

describe('core/airlock-retry: abort and signal', () => {
  it('[AR-21] an abort during a wait ends the run aborted with the reason, at once', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const pending = start(airlock({ classify })(call), clock, half, controller.signal);
    await clock.advance(10);
    expect(clock.pending()).toBe(1);
    const reason = new Error('stop');
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    expect(clock.pending()).toBe(0);
    await clock.advance(ALL_WAITS);
    expect(at).toHaveLength(1);
    expect(made).toHaveLength(1);
  });

  it('[AR-22] [regression] an abort while the call is pending is not classified', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const { classify, made } = classifier();
    const call = spy((signal: AbortSignal): Promise<number> => untilAborted(signal));
    const pending = start(airlock({ classify })(call.fn), clock, half, controller.signal);
    await flush();
    const reason = new Error('stop');
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    expect(made).toHaveLength(0);
    expect(call.calls).toHaveLength(1);
  });

  it.each([
    ['the default options', {}],
    ['times 0', { times: 0 }],
  ])(
    '[AR-23] a transient failure that arrives after an abort is not tried again (%s)',
    async (_label, options) => {
      const clock = manualClock();
      const controller = new AbortController();
      const release = deferred<number>();
      const call = spy((): Promise<number> => release.promise);
      const { classify } = classifier();
      const target = airlock({ classify, ...options });
      const pending = start(target(call.fn), clock, half, controller.signal);
      await flush();
      const reason = new Error('stop');
      controller.abort(reason);
      release.reject(new Error('lost'));
      expect(reasonOf(await pending)).toBe(reason);
      expect(call.calls).toHaveLength(1);
      expect(clock.pending()).toBe(0);
    },
  );

  it('[AR-24] an abort while the predicate decides wins over its yes', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const answer = deferred<boolean>();
    const { classify } = classifier();
    const { at, call } = flaky(clock, always);
    const predicate = spy(() => answer.promise);
    const target = airlock({ classify, retryOnError: predicate.fn });
    const pending = start(target(call), clock, half, controller.signal);
    await flush();
    expect(predicate.calls).toHaveLength(1);
    const reason = new Error('stop');
    controller.abort(reason);
    answer.resolve(true);
    await clock.advance(ALL_WAITS);
    expect(reasonOf(await pending)).toBe(reason);
    expect(at).toHaveLength(1);
  });

  it("[AR-25] a synchronous throw inside the call is tried again, with the run's own signal each time", async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const { classify } = classifier();
    let tries = 0;
    const call = spy((signal: AbortSignal): Promise<number> => {
      if (tries++ === 0) {
        throw new Error('sync');
      }
      return Promise.resolve(signal.aborted ? 0 : 4);
    });
    const pending = start(airlock({ classify })(call.fn), clock, half, controller.signal);
    await clock.advance(ALL_WAITS);
    expect(await pending).toEqual({ kind: 'ok', value: 4 });
    expect(call.calls).toHaveLength(2);
    for (const [signal] of call.calls) expect(signal).toBe(controller.signal);
  });
});
