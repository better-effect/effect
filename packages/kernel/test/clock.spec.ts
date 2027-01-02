import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { resolveContext } from '../src/internal/context.ts';
import type { Clock, SleepOptions } from '../src/types.ts';
import { expectAssignable, expectNotAssignable, typeOnly } from './support/expect-type.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import { early, flush, settledPlain, throwNow, untilAborted } from './support/ops.ts';
import { countAbortAdds, observe } from './support/probes.ts';
import { trackTimers } from './support/host-timers.ts';
import { rejectionOf } from './support/thrown-by.ts';

const realClock: Clock = resolveContext().clock;

interface RecordedSleep {
  readonly args: readonly unknown[];
}

interface RecordingClock extends Clock {
  readonly calls: RecordedSleep[];
}

function recordingClock(wall = 0): RecordingClock {
  const calls: RecordedSleep[] = [];
  return {
    calls,
    now: () => wall,
    async sleep(...args: [number, SleepOptions?]) {
      calls.push({ args });
      return Promise.resolve();
    },
  };
}

function optionsOf(call: RecordedSleep | undefined): SleepOptions | undefined {
  const second = call?.args[1];
  return typeof second === 'object' && second !== null ? second : undefined;
}

describe('core/clock', () => {
  it("[B-Clock-coreconc01-01] a custom clock receives sleep(ms, { signal }) with the run's own signal", async () => {
    const clock = recordingClock();
    const controller = abortController();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(250);
    });
    const outcome = await settledPlain(target, { clock, signal: controller.signal });
    expect(outcome).toStrictEqual({ kind: 'ok', value: undefined });
    expect(clock.calls).toHaveLength(1);
    const call = clock.calls[0];
    expect(call?.args.length).toBe(2);
    expect(call?.args[0]).toBe(250);
    const options = optionsOf(call);
    expect(options).toBeDefined();
    expect(Object.is(options?.signal, controller.signal)).toBe(true);
  });

  it('[B-Clock-coreconc01-01] a run without a signal still hands the clock an options object', async () => {
    const clock = recordingClock();
    let bodySignal: AbortSignal | undefined;
    const target = op('target')(async (ctx) => {
      bodySignal = ctx.signal;
      await ctx.sleep(10);
    });
    const outcome = await settledPlain(target, { clock });
    expect(outcome).toStrictEqual({ kind: 'ok', value: undefined });
    expect(clock.calls).toHaveLength(1);
    expect(clock.calls[0]?.args[0]).toBe(10);
    expect(bodySignal?.aborted).toBe(false);
  });

  it('[B-TestClock-coreconc05-06] sleep(ms, { signal: null }) reaches the clock as "no signal"', async () => {
    const clock = recordingClock();
    const controller = abortController();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(40, { signal: null });
    });
    const outcome = await settledPlain(target, { clock, signal: controller.signal });
    expect(outcome).toStrictEqual({ kind: 'ok', value: undefined });
    expect(clock.calls).toHaveLength(1);
    const call = clock.calls[0];
    expect(call?.args[0]).toBe(40);
    const options = optionsOf(call);
    expect(options).toBeDefined();
    expect(options !== undefined && 'signal' in options).toBe(true);
    expect(options?.signal).toBeUndefined();
  });

  it("[B-Clock-coreconc01-01] an explicit signal in the options replaces the run's signal for that one sleep", async () => {
    const clock = recordingClock();
    const runController = abortController();
    const otherController = abortController();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(5, { signal: otherController.signal });
    });
    const outcome = await settledPlain(target, { clock, signal: runController.signal });
    expect(outcome).toStrictEqual({ kind: 'ok', value: undefined });
    expect(clock.calls).toHaveLength(1);
    const options = optionsOf(clock.calls[0]);
    expect(Object.is(options?.signal, otherController.signal)).toBe(true);
    expect(Object.is(options?.signal, runController.signal)).toBe(false);
  });

  it('[B-Clock-coreconc01-01] now and random do not take part in the options change', async () => {
    const clock = recordingClock(1234);
    const target = op('target')(async (ctx) => Promise.resolve([ctx.now(), ctx.random()]));
    const outcome = await settledPlain(target, { clock, random: () => 0.5 });
    expect(outcome).toStrictEqual({ kind: 'ok', value: [1234, 0.5] });
    expect(clock.calls).toHaveLength(0);
  });

  it('[B-TestClock-coreconc05-06] cleanup can still wait on the clock after the abort with sleep(ms, { signal: null })', async () => {
    const clock = manualClock();
    const controller = abortController();
    const log: string[] = [];
    const target = op('target')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000, { signal: null });
        log.push('cleanup finished');
      }
    });
    const pending = settledPlain(target, { clock, signal: controller.signal });
    const state = observe(pending);
    await flush();
    controller.abort('halt');
    await flush();
    expect(log).toStrictEqual(['cleanup started']);
    expect(state().state).toBe('pending');
    expect(clock.pending()).toBe(1);
    await clock.advance(1000);
    expect(log).toStrictEqual(['cleanup started', 'cleanup finished']);
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-TestClock-coreconc05-06] a plain sleep(ms) in cleanup rejects at once with the abort reason and registers no timer', async () => {
    const clock = manualClock();
    const controller = abortController();
    const log: string[] = [];
    let cleanupRejection: unknown;
    const target = op('target')(async (ctx) => {
      try {
        await untilAborted(ctx.signal);
      } finally {
        log.push('cleanup started');
        cleanupRejection = await rejectionOf(ctx.sleep(1000));
      }
    });
    const pending = settledPlain(target, { clock, signal: controller.signal });
    await flush();
    controller.abort('halt');
    await flush();
    expect(cleanupRejection).toBe('halt');
    expect(log).toStrictEqual(['cleanup started']);
    expect(clock.pending()).toBe(0);
    expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
  });

  it("[B-Clock-coreconc01-01] the default clock's now() follows wall time", async () => {
    const target = op('target')(async (ctx) => Promise.resolve(ctx.now()));
    const before = Date.now();
    const outcome = await settledPlain(target);
    const after = Date.now();
    expect(outcome.kind).toBe('ok');
    const value = outcome.kind === 'ok' ? outcome.value : Number.NaN;
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });

  it('[B-Clock-coreconc01-01] a clock whose wall time jumps forwards and backwards is followed exactly', async () => {
    const clock = manualClock();
    const readings: number[] = [];
    clock.setWall(5000);
    readings.push(clock.now());
    clock.setWall(9000);
    readings.push(clock.now());
    clock.setWall(1000);
    readings.push(clock.now());
    expect(readings).toStrictEqual([5000, 9000, 1000]);
    expect(BigInt(readings[2] ?? 0) * 1_000_000n).toBe(1_000_000_000n);
    const target = op('target')(async (ctx) => Promise.resolve(ctx.now()));
    expect(await settledPlain(target, { clock })).toStrictEqual({ kind: 'ok', value: 1000 });
  });

  it('[B-Clock-coreconc01-02] the default monotonic reading never decreases', () => {
    const monotonic = (): number => realClock.monotonic?.() ?? Number.NaN;
    expect(typeof realClock.monotonic).toBe('function');
    let previous = monotonic();
    expect(Number.isFinite(previous)).toBe(true);
    for (let i = 0; i < 1000; i += 1) {
      const next = monotonic();
      expect(next >= previous).toBe(true);
      previous = next;
    }
  });

  it('[B-Clock-coreconc01-02] the manual clock moves wall time and monotonic time apart', async () => {
    const clock = manualClock(1000);
    expect(clock.monotonic()).toBe(0);
    expect(clock.now()).toBe(1000);
    clock.setWall(0);
    expect(clock.monotonic()).toBe(0);
    await clock.advance(100);
    expect(clock.monotonic()).toBe(100);
    expect(clock.now()).toBe(100);
  });

  it("[new] the default clock's sleep(ms, { signal }) resolves after the delay", async () => {
    const controller = abortController();
    const timers = trackTimers();
    try {
      const pending = realClock.sleep(20, { signal: controller.signal });
      const state = observe(pending);
      expect(abortListenerCount(controller.signal)).toBe(1);
      expect(state().state).toBe('pending');
      await expect(pending).resolves.toBeUndefined();
      expect(state()).toStrictEqual({ state: 'resolved', value: undefined });
      expect(timers.created()).toBe(1);
      expect(timers.live()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      timers.restore();
    }
  });

  it("[new] the default clock's sleep rejects with signal.reason on abort and clears its timer", async () => {
    const controller = abortController();
    const reason = { code: 'stop-now' };
    const timers = trackTimers();
    try {
      const pending = realClock.sleep(60_000, { signal: controller.signal });
      const rejection = rejectionOf(pending);
      expect(timers.live()).toBe(1);
      expect(abortListenerCount(controller.signal)).toBe(1);
      controller.abort(reason);
      expect(Object.is(await rejection, reason)).toBe(true);
      expect(timers.live()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      timers.restore();
    }
  });

  it('[new] an already aborted signal rejects at once and creates neither timer nor listener', async () => {
    const controller = abortController();
    const reason = { code: 'already' };
    controller.abort(reason);
    const adds = countAbortAdds(controller.signal);
    const timers = trackTimers();
    try {
      const caught = await rejectionOf(realClock.sleep(1000, { signal: controller.signal }));
      expect(Object.is(caught, reason)).toBe(true);
      expect(timers.created()).toBe(0);
      expect(adds()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      timers.restore();
    }
  });

  it('[new] sleep(ms) with no options or with { signal: undefined } is not abortable', async () => {
    const results = await Promise.all([
      realClock.sleep(30),
      realClock.sleep(30, {}),
      realClock.sleep(30, { signal: undefined }),
    ]);
    expect(results).toStrictEqual([undefined, undefined, undefined]);
  });

  it('[new] sleep(0) resolves on the next timer turn and not synchronously', async () => {
    const controller = abortController();
    const pending = realClock.sleep(0, { signal: controller.signal });
    const state = observe(pending);
    expect(state().state).toBe('pending');
    await Promise.resolve();
    expect(state().state).toBe('pending');
    await pending;
    expect(state()).toStrictEqual({ state: 'resolved', value: undefined });
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[new] a clock whose sleep still takes a positional signal is a type error', async () => {
    interface LegacyClock {
      readonly now: () => number;
      readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
    }
    interface CurrentClock {
      readonly now: () => number;
      readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
    }
    expectNotAssignable<Clock, LegacyClock>();
    expectAssignable<Clock, CurrentClock>();
    const clock: Clock = { now: () => 0, sleep: async () => Promise.resolve() };
    await expect(clock.sleep(1, { signal: null })).resolves.toBeUndefined();
  });

  it("[new] calling a clock's sleep with a bare AbortSignal as the second argument is a type error", async () => {
    const clock = recordingClock();
    const signal = abortController().signal;
    typeOnly(() => [
      // @ts-expect-error -- a bare signal is not an options object
      clock.sleep(10, signal),
    ]);
    await clock.sleep(10, { signal });
    await clock.sleep(10, { signal: null });
    await clock.sleep(10);
    expect(clock.calls).toHaveLength(3);
    expect(Object.is(optionsOf(clock.calls[0])?.signal, signal)).toBe(true);
    expect(optionsOf(clock.calls[1])?.signal).toBeNull();
    expect(clock.calls[2]?.args.length).toBe(1);
  });

  it('[new] a clock whose sleep rejects is a defect of the op unless the rejection is the abort reason', async () => {
    const broken = { code: 'tick-broke' };
    const rejected = deferred<undefined>();
    rejected.reject(broken);
    const clock: Clock = {
      now: () => 0,
      sleep: async () => early(rejected.promise),
    };
    const target = op('target')(async (ctx) => {
      await ctx.sleep(5);
    });
    const outcome = await settledPlain(target, { clock });
    expect(outcome.kind).toBe('defect');
    expect(outcome).toStrictEqual({ kind: 'defect', defect: broken });
    expect(outcome.kind === 'defect' ? outcome.defect : undefined).toBe(broken);
  });

  it('[new] a throwing clock sleep (synchronous throw) is a defect with the thrown value', async () => {
    const thrown = new Error('no timers');
    const clock: Clock = {
      now: () => 0,
      sleep: () => throwNow(thrown),
    };
    const target = op('target')(async (ctx) => {
      await ctx.sleep(5);
    });
    const outcome = await settledPlain(target, { clock });
    expect(outcome).toStrictEqual({ kind: 'defect', defect: thrown });
    expect(outcome.kind === 'defect' ? outcome.defect : undefined).toBe(thrown);
  });
});
