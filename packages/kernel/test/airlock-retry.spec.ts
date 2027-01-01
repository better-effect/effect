import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { NamedError } from '../src/named-error.ts';
import {
  ALL_WAITS,
  always,
  classifier,
  finish,
  flaky,
  half,
  start,
} from './support/airlock-retry.ts';
import type { Failure } from './support/airlock-retry.ts';
import { manualClock } from './support/manual-clock.ts';
import { defectOf, spy } from './support/ops.ts';
import { assertFailure } from './support/outcomes.ts';
import { thenableOf } from './support/thenable.ts';

class Throttled extends NamedError('Throttled')<{ cause: unknown; retryAfter: number }> {
  readonly transient = true as const;
}

const POLICY_MESSAGE = 'airlock: policy must return milliseconds of 0 or more, or undefined';

const LATER_ANSWERS: readonly (readonly [string, (answer: boolean) => PromiseLike<boolean>])[] = [
  ['a promise', async (answer) => Promise.resolve(answer)],
  ['a thenable that is no promise', thenableOf],
];

const TAG_OPTIONS: readonly (readonly [
  string,
  'QueryFailed' | readonly ('QueryFailed' | 'Refused')[],
])[] = [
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

describe('core/airlock-retry: default retry', () => {
  it('[AR-01] a transient failure is tried again with the default backoff until the tries are used up', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify })(call), clock);
    await clock.advance(ALL_WAITS);
    expect(at).toStrictEqual([0, 50, 150, 350]);
    expect(made).toHaveLength(4);
    expect(assertFailure(outcome)).toBe(made[3]);
  });

  it('[AR-02] a retry that succeeds ends ok and classify ran once per failed try', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, 2, 9);
    const outcome = await finish(airlock({ classify })(call), clock);
    expect(outcome).toStrictEqual({ kind: 'ok', value: 9 });
    expect(at).toHaveLength(3);
    expect(made).toHaveLength(2);
  });

  for (const message of ['refused', 'bad']) {
    it(`[AR-03] [regression] a failure that is not flagged transient is not tried again (${message})`, async () => {
      const clock = manualClock();
      const { classify, made } = classifier();
      const { at, call } = flaky(clock, always, 0, message);
      const outcome = await finish(airlock({ classify })(call), clock);
      expect(at).toHaveLength(1);
      expect(assertFailure(outcome)).toBe(made[0]);
    });
  }

  it('[AR-04] the named defaults have unit-free names', async () => {
    const module: object = await import('../src/airlock.ts');
    const names = [
      'AIRLOCK_RETRY_TIMES',
      'AIRLOCK_RETRY_BASE',
      'AIRLOCK_RETRY_FACTOR',
      'AIRLOCK_RETRY_MAX_DELAY',
    ];
    expect(names.map((name): unknown => Reflect.get(module, name))).toStrictEqual([
      3, 100, 2, 2000,
    ]);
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
    expect(assertFailure(outcome)).toBe(made[0]);
    expect(random.calls).toHaveLength(0);
  });

  it('[AR-06] a predicate decides and receives the classified object', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, 1, 4, 'bad');
    const predicate = spy((failure: Failure) => failure.name === 'QueryFailed');
    const outcome = await finish(airlock({ classify, retryOnError: predicate.fn })(call), clock);
    expect(outcome).toStrictEqual({ kind: 'ok', value: 4 });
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
    expect(assertFailure(outcome)).toBe(made[0]);
  });

  for (const [kind, answer] of LATER_ANSWERS) {
    it(`[AR-08] an answer that arrives later is awaited (${kind})`, async () => {
      const clock = manualClock();
      const { classify, made } = classifier();
      const { at, call } = flaky(clock, always, 0, 'bad');
      let asked = 0;
      const retryOnError = (): PromiseLike<boolean> => answer(asked++ === 0);
      const outcome = await finish(airlock({ classify, retryOnError })(call), clock);
      expect(at).toHaveLength(2);
      expect(assertFailure(outcome)).toBe(made[1]);
    });
  }

  for (const [label, retryOnError] of TAG_OPTIONS) {
    it(`[AR-09] a tag or a list of tags picks the failures and replaces the default (${label})`, async () => {
      const clock = manualClock();
      const { classify } = classifier();
      const target = airlock({ classify, retryOnError });
      const picked = flaky(clock, 1, 1, 'bad');
      expect(await finish(target(picked.call), clock)).toStrictEqual({ kind: 'ok', value: 1 });
      expect(picked.at).toHaveLength(2);
      const flagged = flaky(clock, always);
      expect((await finish(target(flagged.call), clock)).kind).toBe('failure');
      expect(flagged.at).toHaveLength(1);
    });
  }
});

describe('core/airlock-retry: policy fields', () => {
  it('[AR-10] times bounds the extra tries', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify, times: 1 })(call), clock);
    expect(at).toHaveLength(2);
    expect(assertFailure(outcome)).toBe(made[1]);
  });

  it('[AR-11] [regression] times 0 makes one call and ends with a typed failure', async () => {
    const clock = manualClock();
    const { classify, made } = classifier();
    const { at, call } = flaky(clock, always);
    const outcome = await finish(airlock({ classify, times: 0 })(call), clock);
    expect(at).toHaveLength(1);
    expect(assertFailure(outcome)).toBe(made[0]);
  });

  it('[AR-12] a fixed delay spaces the tries and reads no random number', async () => {
    const clock = manualClock();
    const { classify } = classifier();
    const { at, call } = flaky(clock, always);
    const random = spy(half);
    await finish(airlock({ classify, delay: 30 })(call), clock, random.fn);
    expect(at).toStrictEqual([0, 30, 60, 90]);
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
    expect(assertFailure(await pending)).toBe(made[2]);
    expect(at).toStrictEqual([0, 10, 30]);
    expect(records.map((record) => record.attempt)).toStrictEqual([1, 2, 3]);
    expect(records.map((record) => record.startedAt)).toStrictEqual([500, 500, 500]);
    expect(records.map((record) => record.elapsed)).toStrictEqual([0, 10, 30]);
    expect(records.map((record) => record.random)).toStrictEqual([0.5, 0.5, 0.5]);
    for (const [index, record] of records.entries()) {
      expect(record.error).toBe(made[index]);
    }
  });

  for (const { times, failing, calls, ok } of COUNTED_POLICIES) {
    it(`[AR-14] the count bounds a policy too (times ${String(times)}, ${String(calls)} calls)`, async () => {
      const clock = manualClock();
      const { classify, made } = classifier();
      const { at, call } = flaky(clock, failing, 7);
      const options = { classify, policy: () => 5, ...(times === undefined ? {} : { times }) };
      const outcome = await finish(airlock(options)(call), clock);
      expect(at).toHaveLength(calls);
      expect(outcome).toStrictEqual(
        ok ? { kind: 'ok', value: 7 } : { kind: 'failure', error: made.at(-1) },
      );
    });
  }

  for (const { planned, delay, retryAfter, second } of HINTS) {
    it(`[AR-15] a retryAfter hint never shortens the wait (${planned}, hint ${String(retryAfter)})`, async () => {
      const clock = manualClock();
      const { at, call } = flaky(clock, 1, 1);
      const classify = throttled(retryAfter);
      const options = { classify, ...(delay === undefined ? {} : { delay }) };
      expect(await finish(airlock(options)(call), clock)).toStrictEqual({ kind: 'ok', value: 1 });
      expect(at).toStrictEqual([0, second]);
    });
  }

  it('[AR-16] a policy result is rounded up and 0 means no wait', async () => {
    const clock = manualClock();
    const { classify } = classifier();
    const { at, call } = flaky(clock, 2, 1);
    const target = airlock({ classify, policy: (info) => (info.attempt === 1 ? 2.1 : 0) });
    expect(await finish(target(call), clock)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(at).toStrictEqual([0, 3, 3]);
  });

  for (const result of [-5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`[AR-16a] an unusable policy result is a defect, whatever the hint says (${String(result)})`, async () => {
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
      expect(assertFailure(await start(target(stopped.call), clock))).toBe(made[1]);
      expect(stopped.at).toHaveLength(1);
    });
  }
});
