import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { fakeClock } from '../src/index.ts';
import type { FakeClockOptions } from '../src/index.ts';
import { early, flush, flushAll, watch } from './support/async.ts';
import { RESOLVED, hostTimerTurn, microtasks, observe } from './support/clock-contract.ts';

describe('test/fake-clock', () => {
  it('[B-TestClock-coreconc05-11] monotonic reading versus wall time', async () => {
    const clock = fakeClock();
    const wall0 = clock.now();
    const mono0 = clock.monotonic();
    await clock.advance(1000);
    expect(clock.now() - wall0).toBe(1000);
    expect(clock.monotonic() - mono0).toBe(1000);
    await clock.setTime(500);
    expect(clock.now()).toBe(500);
    expect(clock.monotonic() - mono0).toBe(1000);
    await clock.setTime(1000);
    expect(clock.monotonic() - mono0).toBe(1500);
  });

  it('[B-TestClock-coreconc05-12] invalid movement is rejected', () => {
    const clock = fakeClock({ now: 42 });
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.advance(-1)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.setTime(Number.NaN)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.setTime(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(42);
  });

  it('[B-TestClock-coreconc05-15] a busy yielding task cannot stall advance', async () => {
    const clock = fakeClock();
    let stop = false;
    let secondRan = false;
    async function yieldUntilStopped(): Promise<void> {
      await clock.sleep(1000);
      while (!stop) {
        await flush();
      }
    }
    async function runSecond(): Promise<void> {
      await clock.sleep(2000);
      secondRan = true;
    }
    const busy = early(yieldUntilStopped());
    const second = early(runSecond());
    try {
      await clock.advance(5000);
      expect(secondRan).toBe(true);
    } finally {
      stop = true;
      await Promise.all([busy, second]);
    }
  });

  it('[B-TestClock-coreconc05-16] woken code finishes its awaits before advance resolves', async () => {
    const clock = fakeClock();
    let done = false;
    async function wakeThenAwait(): Promise<void> {
      await clock.sleep(1000);
      for (let i = 0; i < 6; i += 1) {
        await Promise.resolve();
      }
      done = true;
    }
    const work = early(wakeThenAwait());
    await clock.advance(1000);
    expect(done).toBe(true);
    await work;
  });

  it('[B-TestClock-coreconc05-02] no stall warning', async () => {
    const original = console.warn;
    const written: unknown[] = [];
    console.warn = (...args: unknown[]): void => {
      written.push(args);
    };
    try {
      const clock = fakeClock();
      watch(clock.sleep(1000));
      await flushAll(10);
      expect(written).toStrictEqual([]);
    } finally {
      console.warn = original;
    }
  });

  it('[B-fakeClock-misc02-02] fixed now with real sleep', async () => {
    const NOW = Date.UTC(2024, 0, 1);
    const clock = fakeClock({ now: NOW, sleep: 'real' });
    const mono0 = clock.monotonic();
    const began = performance.now();
    await clock.sleep(50);
    expect(performance.now() - began).toBeGreaterThanOrEqual(45);
    expect(clock.now()).toBe(NOW);
    expect(clock.monotonic() - mono0).toBeGreaterThanOrEqual(45);
    const controller = abortController();
    const reason = new Error('stop');
    const aborted = early(clock.sleep(10_000, { signal: controller.signal }));
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    expect(clock.pending()).toStrictEqual([]);
    await clock.advance(1000);
    expect(clock.now()).toBe(NOW + 1000);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[DL-25] an already aborted signal', async () => {
    const reason = new Error('R');
    const signal = AbortSignal.abort(reason);
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ sleep: mode });
      await expect(clock.sleep(100, { signal })).rejects.toBe(reason);
      expect(clock.pending()).toStrictEqual([]);
    }
  });

  it('[B-fakeClock-misc02-01] a sleeping dep stays pending until advance', async () => {
    const clock = fakeClock();
    const began = Date.now();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(100_000, { signal: ctx.signal });
      return 'woke';
    });
    const pending = early(run(target, {}, { clock }));
    const watcher = watch(pending);
    await flushAll();
    expect(watcher.isDone()).toBe(false);
    expect(Date.now() - began).toBeLessThan(2000);
    expect(clock.pending()).toStrictEqual([100_000]);
    await clock.advance(100_000);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'woke' });
  });

  it('[B-fakeClock-misc02-03] a new clock starts at epoch 0 and clocks do not share state', async () => {
    const first = fakeClock();
    const second = fakeClock();
    await first.advance(1000);
    expect(second.now()).toBe(0);
    await second.advance(1000);
    expect(second.now()).toBe(1000);
    expect(first.now()).toBe(1000);
  });

  it('[B-fakeClock-misc02-02] without a clock run option ops use real timers', async () => {
    const untouched = fakeClock();
    const target = op('target')(async (ctx) => {
      await ctx.sleep(1, { signal: ctx.signal });
      return 'real';
    });
    expect(await run(target, {})).toStrictEqual({ kind: 'ok', value: 'real' });
    expect(untouched.now()).toBe(0);
  });

  it('[new] the removed tick name is not offered', async () => {
    const clock = fakeClock();
    // @ts-expect-error -- tick was dropped in favour of advance (CF-18)
    expect(clock.tick).toBeUndefined();
    expect(typeof clock.advance).toBe('function');
    expect(typeof clock.setTime).toBe('function');
    await clock.advance(0);
  });

  it('[new] time inputs are epoch milliseconds only', async () => {
    const a = fakeClock({ now: Date.UTC(2023, 11, 31, 11) });
    const b = fakeClock();
    await b.setTime(Date.UTC(2023, 11, 31, 11));
    expect(a.now()).toBe(1_704_020_400_000);
    expect(b.now()).toBe(a.now());
  });

  it('[new] a Date is not a time input', () => {
    // @ts-expect-error -- a Date is not epoch milliseconds (DL-58)
    const options: FakeClockOptions = { now: new Date(0) };
    expect(options).toBeDefined();
    const clock = fakeClock();
    // @ts-expect-error -- setTime takes epoch milliseconds only (DL-58)
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that setTime throws synchronously, not as a rejection
    expect(() => clock.setTime(new Date(0))).toThrow(RangeError);
  });

  it('[new] a Date that gets past the types is rejected like any non-finite time', () => {
    const smuggled = new Date(0);
    // @ts-expect-error -- the case hands a Date past the types to the start time
    expect(() => fakeClock({ now: smuggled })).toThrow(RangeError);
    const clock = fakeClock({ now: 7 });
    // @ts-expect-error -- the case hands a Date past the types to setTime
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that setTime throws synchronously, not as a rejection
    expect(() => clock.setTime(smuggled)).toThrow(RangeError);
    expect(clock.now()).toBe(7);
  });

  it('[new] a reading before the epoch is a valid time', async () => {
    const clock = fakeClock({ now: -5000 });
    expect(clock.now()).toBe(-5000);
    await clock.setTime(-1);
    expect(clock.now()).toBe(-1);
  });

  it('[new] an aborted sleep removes its timer and rejects with the reason', async () => {
    const clock = fakeClock();
    const controller = abortController();
    const reason = new Error('R');
    let ran = false;
    async function sleepThenRun(): Promise<void> {
      await clock.sleep(60_000, { signal: controller.signal });
      ran = true;
    }
    const sleeper = early(sleepThenRun());
    controller.abort(reason);
    await expect(sleeper).rejects.toBe(reason);
    expect(clock.pending()).toStrictEqual([]);
    await clock.advance(60_000);
    expect(ran).toBe(false);
  });

  it('[new] a timer scheduled by a fired timer inside the window is fired', async () => {
    const clock = fakeClock();
    const record: number[] = [];
    async function sleepTwice(): Promise<void> {
      await clock.sleep(1000);
      await clock.sleep(500);
      record.push(clock.now());
    }
    const chain = early(sleepTwice());
    await clock.advance(2000);
    expect(record).toStrictEqual([1500]);
    expect(clock.now()).toBe(2000);
    await chain;
  });

  it('[new] advance(0) wakes no virtual timer that is not due; a 0 ms sleep resolves on the next settle turn', async () => {
    const clock = fakeClock();
    const woke: string[] = [];
    async function wakeAfter(ms: number, name: string): Promise<void> {
      await clock.sleep(ms);
      woke.push(name);
    }
    const zero = early(wakeAfter(0, 'zero'));
    const ten = early(wakeAfter(10, 'ten'));
    await clock.advance(0);
    expect(woke).not.toContain('ten');
    expect(clock.pending()).toStrictEqual([10]);
    await zero;
    expect(woke).toContain('zero');
    await clock.advance(10);
    await ten;
    expect(woke).toContain('ten');
  });

  it('[new] a sleep of 0, a negative or NaN ms is never a virtual timer, also in real mode', async () => {
    const clocks = [fakeClock(), fakeClock({ sleep: 'real' })];
    const sleeps = clocks.flatMap((clock) =>
      [0, -5, Number.NaN].map((ms) => observe(clock.sleep(ms))),
    );
    await microtasks();
    expect(sleeps.map((sleeping) => sleeping.isDone())).toStrictEqual(
      Array.from({ length: 6 }, () => false),
    );
    expect(clocks.map((clock) => clock.pending())).toStrictEqual([[], []]);
    await hostTimerTurn();
    await flush();
    expect(sleeps.map((sleeping) => sleeping.isDone())).toStrictEqual(
      Array.from({ length: 6 }, () => true),
    );
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the callback returns each outcome promise unchanged for Promise.all
    const outcomes = await Promise.all(sleeps.map((sleeping) => sleeping.outcome));
    expect(outcomes).toStrictEqual(Array.from({ length: 6 }, () => RESOLVED));
  });

  it('[CF-18] invalid advance values', () => {
    const clock = fakeClock({ now: 9 });
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.advance(-1)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.setTime(Number.NaN)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- the case pins that advance and setTime throw synchronously, not as a rejection
    expect(() => clock.setTime(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(9);
  });
});
