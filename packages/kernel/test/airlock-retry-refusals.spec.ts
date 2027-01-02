import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { abortController } from './support/abort-controller.ts';
import {
  ALL_WAITS,
  always,
  classifier,
  ConnectionLost,
  finish,
  flaky,
  half,
  start,
} from './support/airlock-retry.ts';
import type { Failure } from './support/airlock-retry.ts';
import { deferred } from './support/deferred.ts';
import { manualClock } from './support/manual-clock.ts';
import { defectOf, flush, reasonOf, spy, throwNow, untilAborted } from './support/ops.ts';

const TIMES_MESSAGE = 'airlock: times must be a count';
const DELAY_MESSAGE = 'airlock: delay must be whole milliseconds';
const SPACING_MESSAGE = 'airlock: give delay or policy, not both';

function expectRange(make: () => unknown, message: string): void {
  expect(make).toThrow(RangeError);
  expect(make).toThrow(message);
}

const ABORTED_OPTIONS: readonly (readonly [string, { readonly times?: number }])[] = [
  ['the default options', {}],
  ['times 0', { times: 0 }],
];

const FAILING_CALLBACKS: readonly (readonly [
  string,
  (classify: (thrown: unknown) => Failure, broken: Error) => Airlock<Failure>,
])[] = [
  [
    'a predicate that throws',
    (classify, broken) => airlock({ classify, retryOnError: () => throwNow(broken) }),
  ],
  [
    'a predicate that rejects',
    (classify, broken) => airlock({ classify, retryOnError: async () => Promise.reject(broken) }),
  ],
  [
    'a policy that throws',
    (classify, broken) => airlock({ classify, policy: () => throwNow(broken) }),
  ],
];

describe('core/airlock-retry: invalid input', () => {
  for (const times of [
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.MAX_SAFE_INTEGER + 1,
  ]) {
    it(`[AR-17] an invalid times is rejected when the airlock is created (${String(times)})`, () => {
      const { classify } = classifier();
      expectRange(() => airlock({ classify, times }), TIMES_MESSAGE);
      expectRange(() => airlock({ classify, times, retryOnError: false }), TIMES_MESSAGE);
      expectRange(() => airlock({ classify, times, policy: () => 1 }), TIMES_MESSAGE);
    });
  }

  it('[AR-17a] [regression] the largest safe integer is a valid times', async () => {
    const clock = manualClock();
    const { classify } = classifier();
    const { at, call } = flaky(clock, 0, 1);
    const target = airlock({ classify, times: Number.MAX_SAFE_INTEGER });
    expect(await finish(target(call), clock)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(at).toHaveLength(1);
  });

  for (const delay of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`[AR-18] an invalid delay is rejected when the airlock is created (${String(delay)})`, () => {
      const { classify } = classifier();
      expectRange(() => airlock({ classify, delay }), DELAY_MESSAGE);
    });
  }

  it('[AR-18a] delay and policy together are rejected for a caller without types', () => {
    const { classify } = classifier();
    const policy = spy(() => 1);
    const untyped: unknown = { classify, delay: 5, policy: policy.fn };
    expectRange((): unknown => Reflect.apply(airlock, undefined, [untyped]), SPACING_MESSAGE);
    expect(policy.calls).toHaveLength(0);
  });

  for (const [label, make] of FAILING_CALLBACKS) {
    it(`[AR-19] a callback of the caller that fails ends the op as a defect (${label})`, async () => {
      const clock = manualClock();
      const { classify } = classifier();
      const { at, call } = flaky(clock, always);
      const broken = new Error('callback broke');
      const outcome = await finish(make(classify, broken)(call), clock);
      expect(defectOf(outcome)).toBe(broken);
      expect(at).toHaveLength(1);
    });
  }

  it('[AR-20] a classify that throws on a later try ends the op as a defect', async () => {
    const clock = manualClock();
    const broken = new Error('classify broke');
    const { at, call } = flaky(clock, always);
    let asked = 0;
    const classify = (thrown: unknown): ConnectionLost =>
      asked++ > 0 ? throwNow(broken) : new ConnectionLost({ cause: thrown });
    const outcome = await finish(airlock({ classify })(call), clock);
    expect(defectOf(outcome)).toBe(broken);
    expect(at).toHaveLength(2);
  });
});

describe('core/airlock-retry: abort and signal', () => {
  it('[AR-21] an abort during a wait ends the run aborted with the reason, at once', async () => {
    const clock = manualClock();
    const controller = abortController();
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
    const controller = abortController();
    const { classify, made } = classifier();
    const call = spy(async (signal: AbortSignal): Promise<number> => untilAborted(signal));
    const pending = start(airlock({ classify })(call.fn), clock, half, controller.signal);
    await flush();
    const reason = new Error('stop');
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    expect(made).toHaveLength(0);
    expect(call.calls).toHaveLength(1);
  });

  for (const [label, options] of ABORTED_OPTIONS) {
    it(`[AR-23] a transient failure that arrives after an abort is not tried again (${label})`, async () => {
      const clock = manualClock();
      const controller = abortController();
      const release = deferred<number>();
      const call = spy(async (): Promise<number> => release.promise);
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
    });
  }

  it('[AR-24] an abort while the predicate decides wins over its yes', async () => {
    const clock = manualClock();
    const controller = abortController();
    const answer = deferred<boolean>();
    const { classify } = classifier();
    const { at, call } = flaky(clock, always);
    const predicate = spy(async () => answer.promise);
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
    const controller = abortController();
    const { classify } = classifier();
    let tries = 0;
    const call = spy((signal: AbortSignal): PromiseLike<number> => {
      if (tries++ === 0) {
        return throwNow(new Error('sync'));
      }
      return Promise.resolve(signal.aborted ? 0 : 4);
    });
    const pending = start(airlock({ classify })(call.fn), clock, half, controller.signal);
    await clock.advance(ALL_WAITS);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 4 });
    expect(call.calls).toHaveLength(2);
    for (const [signal] of call.calls) expect(signal).toBe(controller.signal);
  });
});
