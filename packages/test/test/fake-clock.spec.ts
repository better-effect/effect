import { describe, expect, it } from '@rstest/core';
import { op, run, timeout } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { fakeClock } from '../src/index.ts';
import type { FakeClockOptions } from '../src/index.ts';
import { early, flush, flushAll, untilAborted, watch } from './support/async.ts';
import { RESOLVED, hostTimerTurn, microtasks, observe } from './support/clock-contract.ts';

const HOUR = 3_600_000;

function sleeping(ms: number, after: () => void = () => {}) {
  return op('sleeping')(async (ctx) => {
    // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
    await ctx.sleep(ms);
    after();
    return 'done';
  });
}

describe('test/fake-clock', () => {
  it('[B-DateTime-coreother02-02] default start is the epoch', () => {
    const clock = fakeClock();
    expect(new Date(clock.now()).toISOString()).toBe('1970-01-01T00:00:00.000Z');
    const text = new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      dateStyle: 'full',
      timeStyle: 'medium',
    }).format(new Date(clock.now()));
    expect(text).toContain('Thursday, January 1, 1970');
    expect(text).toContain('12:00:00 AM');
  });

  it('[B-DateTime-coreother02-01] a chosen start instant', async () => {
    const clock = fakeClock({ now: Date.UTC(2023, 11, 31, 11) });
    const reading = op('reading')((ctx) => Promise.resolve(new Date(ctx.now()).toISOString()));
    const first = await run(reading, {}, { clock });
    expect(first).toEqual({ kind: 'ok', value: '2023-12-31T11:00:00.000Z' });
    await flush();
    expect(await run(reading, {}, { clock })).toEqual({
      kind: 'ok',
      value: '2023-12-31T11:00:00.000Z',
    });
    await clock.advance(1000);
    expect(await run(reading, {}, { clock })).toEqual({
      kind: 'ok',
      value: '2023-12-31T11:00:01.000Z',
    });
  });

  it('[B-TestClock-coreconc05-05] ten hour sleep, no real waiting', async () => {
    const clock = fakeClock();
    let flag = false;
    const began = Date.now();
    const pending = early(
      run(
        sleeping(10 * HOUR, () => {
          flag = true;
        }),
        {},
        { clock },
      ),
    );
    const watcher = watch(pending);
    await flush();
    await clock.advance(9 * HOUR);
    await flush();
    expect(watcher.isDone()).toBe(false);
    expect(flag).toBe(false);
    await clock.advance(11 * HOUR);
    expect(await pending).toEqual({ kind: 'ok', value: 'done' });
    expect(flag).toBe(true);
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it('[B-TestClock-coreconc05-07] sleepers wake in deadline order', async () => {
    const clock = fakeClock();
    let text = '';
    const a = early(
      run(
        sleeping(3 * HOUR, () => {
          text += 'World!';
        }),
        {},
        { clock },
      ),
    );
    const b = early(
      run(
        sleeping(HOUR, () => {
          text += 'Hello, ';
        }),
        {},
        { clock },
      ),
    );
    await flush();
    await clock.advance(HOUR);
    expect(text).toBe('Hello, ');
    await clock.advance(4 * HOUR);
    expect(text).toBe('Hello, World!');
    await Promise.all([a, b]);
  });

  it('[B-TestClock-coreconc05-08] deadlines are computed when each run starts', async () => {
    const clock = fakeClock({ now: 5000 });
    const target = sleeping(1000);
    for (let round = 0; round < 2; round += 1) {
      const pending = early(run(target, {}, { clock }));
      const watcher = watch(pending);
      await flush();
      await clock.advance(999);
      await flush();
      expect(watcher.isDone()).toBe(false);
      await clock.advance(1);
      expect(watcher.isDone()).toBe(true);
      expect(await pending).toEqual({ kind: 'ok', value: 'done' });
    }
  });

  it('[B-TestClock-coreconc05-09] set wakes sleepers', async () => {
    const clock = fakeClock({ now: 1000 });
    let completed = false;
    const pending = early(
      run(
        sleeping(10 * HOUR, () => {
          completed = true;
        }),
        {},
        { clock },
      ),
    );
    await flush();
    await clock.set(1000 + 11 * HOUR);
    expect(completed).toBe(true);
    await pending;
  });

  it('[B-TestClock-coreconc05-10] detached methods work', async () => {
    const clock = fakeClock({ now: 7 });
    // rslint-disable-next-line @typescript-eslint/unbound-method -- the scenario is about detached use
    const { advance } = clock;
    const copy = { ...clock };
    const child: typeof clock = Object.create(clock) as typeof clock;
    await advance(1000);
    await copy.advance(1000);
    await child.advance(1000);
    expect(clock.now()).toBe(7 + 3000);
  });

  it('[B-TestClock-coreconc05-13] woken code sees the intermediate time', async () => {
    const clock = fakeClock({ now: 100 });
    let seen = -1;
    const pending = early(
      run(
        sleeping(1000, () => {
          seen = clock.now();
        }),
        {},
        { clock },
      ),
    );
    await flush();
    await clock.advance(2000);
    expect(seen).toBe(1100);
    expect(clock.now()).toBe(2100);
    await pending;
  });

  it('[B-TestClock-coreconc05-14] sleeps registered during a move are honoured', async () => {
    const loop = (counter: { n: number }) =>
      op('loop')(async (ctx) => {
        for (;;) {
          // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
          await ctx.sleep(1000);
          counter.n += 1;
        }
      });
    const first = fakeClock();
    const byAdvance = { n: 0 };
    // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
    void early(run(loop(byAdvance), {}, { clock: first }));
    await flush();
    await first.advance(5000);
    expect(byAdvance.n).toBe(5);

    const second = fakeClock();
    const bySet = { n: 0 };
    // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
    void early(run(loop(bySet), {}, { clock: second }));
    await flush();
    await second.set(5000);
    expect(bySet.n).toBe(5);

    const third = fakeClock();
    const nested = { n: 0 };
    const child = op('child')(async (ctx) => {
      // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
      await ctx.sleep(1000);
      nested.n += 1;
    });
    const parent = op('parent')(async (ctx) => {
      for (;;) {
        await ctx.use(child);
      }
    });
    // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
    void early(run(parent, {}, { clock: third }));
    await flush();
    await third.advance(5000);
    expect(nested.n).toBe(5);
  });

  it('[B-TestClock-coreconc05-01] pending lists absolute deadlines', () => {
    const clock = fakeClock();
    // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
    void early(clock.sleep(2 * 60_000));
    // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
    void early(clock.sleep(60_000));
    expect(clock.pending).toEqual([60_000, 120_000]);
  });

  it('[B-TestClock-coreconc05-03] an aborted sleep disappears', async () => {
    const clock = fakeClock();
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const reason = new Error('stop');
    const seen: number[] = [];
    const sleeper = early(clock.sleep(60_000, { signal: controller.signal }));
    const observer = early(
      clock.sleep(90_000).then(() => {
        seen.push(clock.now());
      }),
    );
    expect(clock.pending).toContain(60_000);
    controller.abort(reason);
    await expect(sleeper).rejects.toBe(reason);
    expect(clock.pending).not.toContain(60_000);
    await clock.advance(120_000);
    await observer;
    expect(seen).not.toContain(60_000);
  });

  it('[B-TestClock-coreconc05-04] a finished timeout clears its timer', async () => {
    const clock = fakeClock();
    const quick = op('quick')(() => Promise.resolve(5));
    expect(await run(timeout(quick, 60_000), {}, { clock })).toEqual({ kind: 'ok', value: 5 });
    expect(clock.pending).toEqual([]);
    const stops: number[] = [];
    const watcher = early(
      clock.sleep(100_000).then(() => {
        stops.push(clock.now());
      }),
    );
    await clock.advance(120_000);
    await watcher;
    expect(stops).toEqual([100_000]);
  });

  it('[B-TestClock-coreconc05-06] cleanup that sleeps after an abort', async () => {
    const clock = fakeClock();
    const log: string[] = [];
    const target = op('target')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } finally {
        log.push('cleanup started');
        await ctx.sleep(1000, { signal: null });
        log.push('cleanup finished');
      }
    });
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const reason = new Error('abort reason');
    const pending: Promise<Result<never, never>> = early(
      run(target, {}, { clock, signal: controller.signal }),
    );
    const watcher = watch(pending);
    await flush();
    controller.abort(reason);
    await flushAll();
    expect(log).toEqual(['cleanup started']);
    expect(watcher.isDone()).toBe(false);
    await clock.advance(1000);
    expect(log).toEqual(['cleanup started', 'cleanup finished']);
    expect(await pending).toEqual({ kind: 'aborted', reason });
  });

  it('[B-TestClock-coreconc05-11] monotonic reading versus wall time', async () => {
    const clock = fakeClock();
    const wall0 = clock.now();
    const mono0 = clock.monotonic();
    await clock.advance(1000);
    expect(clock.now() - wall0).toBe(1000);
    expect(clock.monotonic() - mono0).toBe(1000);
    await clock.set(500);
    expect(clock.now()).toBe(500);
    expect(clock.monotonic() - mono0).toBe(1000);
    await clock.set(1000);
    expect(clock.monotonic() - mono0).toBe(1500);
  });

  it('[B-TestClock-coreconc05-12] invalid movement is rejected', () => {
    const clock = fakeClock({ now: 42 });
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => clock.set(Number.NaN)).toThrow(RangeError);
    expect(() => clock.set(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(42);
  });

  it('[B-TestClock-coreconc05-15] a busy yielding task cannot stall advance', async () => {
    const clock = fakeClock();
    let stop = false;
    let secondRan = false;
    const busy = early(
      clock.sleep(1000).then(async () => {
        while (!stop) {
          await flush();
        }
      }),
    );
    const second = early(
      clock.sleep(2000).then(() => {
        secondRan = true;
      }),
    );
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
    const work = early(
      clock.sleep(1000).then(async () => {
        for (let i = 0; i < 6; i += 1) {
          await Promise.resolve();
        }
        done = true;
      }),
    );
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
      // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
      void early(clock.sleep(1000));
      await flushAll(10);
      expect(written).toEqual([]);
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
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const reason = new Error('stop');
    const aborted = early(clock.sleep(10_000, { signal: controller.signal }));
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    expect(clock.pending).toEqual([]);
    await clock.advance(1000);
    expect(clock.now()).toBe(NOW + 1000);
    expect(clock.pending).toEqual([]);
  });

  it('[DL-25] an already aborted signal', async () => {
    const reason = new Error('R');
    const signal = AbortSignal.abort(reason);
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ sleep: mode });
      await expect(clock.sleep(100, { signal })).rejects.toBe(reason);
      expect(clock.pending).toEqual([]);
    }
  });

  it('[B-fakeClock-misc02-01] a sleeping dep stays pending until advance', async () => {
    const clock = fakeClock();
    const began = Date.now();
    const target = op('target')(async (ctx) => {
      // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
      await ctx.sleep(100_000);
      return 'woke';
    });
    const pending = early(run(target, {}, { clock }));
    const watcher = watch(pending);
    await flushAll();
    expect(watcher.isDone()).toBe(false);
    expect(Date.now() - began).toBeLessThan(2000);
    expect(clock.pending).toEqual([100_000]);
    await clock.advance(100_000);
    expect(await pending).toEqual({ kind: 'ok', value: 'woke' });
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
      // eslint-disable-next-line @better-effect/forward-signal -- the test op sleeps on purpose and is never cancelled mid-sleep
      await ctx.sleep(1);
      return 'real';
    });
    expect(await run(target, {})).toEqual({ kind: 'ok', value: 'real' });
    expect(untouched.now()).toBe(0);
  });

  it('[new] the removed tick name is not offered', async () => {
    const clock = fakeClock();
    // @ts-expect-error -- tick was dropped in favour of advance (CF-18)
    expect(clock.tick).toBeUndefined();
    expect(typeof clock.advance).toBe('function');
    expect(typeof clock.set).toBe('function');
    await clock.advance(0);
  });

  it('[new] time inputs are epoch milliseconds only', async () => {
    const a = fakeClock({ now: Date.UTC(2023, 11, 31, 11) });
    const b = fakeClock();
    await b.set(Date.UTC(2023, 11, 31, 11));
    expect(a.now()).toBe(1_704_020_400_000);
    expect(b.now()).toBe(a.now());
  });

  it('[new] a Date is not a time input', () => {
    // @ts-expect-error -- a Date is not epoch milliseconds (DL-58)
    const options: FakeClockOptions = { now: new Date(0) };
    expect(options).toBeDefined();
    const clock = fakeClock();
    // @ts-expect-error -- set takes epoch milliseconds only (DL-58)
    expect(() => clock.set(new Date(0))).toThrow(RangeError);
  });

  it('[new] a Date that gets past the types is rejected like any non-finite time', () => {
    const smuggled = new Date(0) as unknown as number;
    expect(() => fakeClock({ now: smuggled })).toThrow(RangeError);
    const clock = fakeClock({ now: 7 });
    expect(() => clock.set(smuggled)).toThrow(RangeError);
    expect(clock.now()).toBe(7);
  });

  it('[new] a reading before the epoch is a valid time', async () => {
    const clock = fakeClock({ now: -5000 });
    expect(clock.now()).toBe(-5000);
    await clock.set(-1);
    expect(clock.now()).toBe(-1);
  });

  it('[new] an aborted sleep removes its timer and rejects with the reason', async () => {
    const clock = fakeClock();
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const controller = new AbortController();
    const reason = new Error('R');
    let ran = false;
    const sleeper = early(
      clock.sleep(60_000, { signal: controller.signal }).then(() => {
        ran = true;
      }),
    );
    controller.abort(reason);
    await expect(sleeper).rejects.toBe(reason);
    expect(clock.pending).toEqual([]);
    await clock.advance(60_000);
    expect(ran).toBe(false);
  });

  it('[new] a timer scheduled by a fired timer inside the window is fired', async () => {
    const clock = fakeClock();
    const record: number[] = [];
    const chain = early(
      clock
        .sleep(1000)
        .then(() => clock.sleep(500))
        .then(() => {
          record.push(clock.now());
        }),
    );
    await clock.advance(2000);
    expect(record).toEqual([1500]);
    expect(clock.now()).toBe(2000);
    await chain;
  });

  it('[new] advance(0) wakes no virtual timer that is not due; a 0 ms sleep resolves on the host timer', async () => {
    const clock = fakeClock();
    const woke: string[] = [];
    const zero = early(
      clock.sleep(0).then(() => {
        woke.push('zero');
      }),
    );
    const ten = early(
      clock.sleep(10).then(() => {
        woke.push('ten');
      }),
    );
    await clock.advance(0);
    expect(woke).not.toContain('ten');
    expect(clock.pending).toEqual([10]);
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
    expect(sleeps.map((sleeping) => sleeping.isDone())).toEqual(
      Array.from({ length: 6 }, () => false),
    );
    expect(clocks.map((clock) => clock.pending)).toEqual([[], []]);
    await hostTimerTurn();
    expect(sleeps.map((sleeping) => sleeping.isDone())).toEqual(
      Array.from({ length: 6 }, () => true),
    );
    const outcomes = await Promise.all(sleeps.map((sleeping) => sleeping.outcome));
    expect(outcomes).toEqual(Array.from({ length: 6 }, () => RESOLVED));
  });

  it('[CF-18] invalid advance values', () => {
    const clock = fakeClock({ now: 9 });
    expect(() => clock.advance(-1)).toThrow(RangeError);
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => clock.set(Number.NaN)).toThrow(RangeError);
    expect(() => clock.set(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(9);
  });
});
