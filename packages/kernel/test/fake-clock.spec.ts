import { describe, expect, it } from '@rstest/core';
import { DEFAULT_FAKE_CLOCK_START, fakeClock, op, run } from '../src/index.ts';
import type { Clock, FakeClock } from '../src/index.ts';
import { abortController } from './support/abort-controller.ts';
import { expectAssignable } from './support/expect-type.ts';
import { trackTimers } from './support/host-timers.ts';
import { abortListenerCount } from './support/listeners.ts';
import { early, flush } from './support/ops.ts';

const MINUTE = 60_000;

async function record(clock: FakeClock, ms: number, log: string[], name: string): Promise<void> {
  await clock.sleep(ms);
  log.push(name);
}

function readNow(clock: Clock): number {
  return clock.now();
}

describe('kernel/fake-clock', () => {
  it('[new] the kernel entry offers fakeClock and its default start is DEFAULT_FAKE_CLOCK_START, the epoch', () => {
    expect(typeof fakeClock).toBe('function');
    expect(DEFAULT_FAKE_CLOCK_START).toBe(0);
    expect(fakeClock().now()).toBe(DEFAULT_FAKE_CLOCK_START);
    expect(new Date(fakeClock().now()).toISOString()).toBe('1970-01-01T00:00:00.000Z');
  });

  it('[new] a chosen start is the first reading and two clocks share no state', async () => {
    const first = fakeClock({ now: 1_000 });
    const second = fakeClock();
    expect(first.now()).toBe(1_000);
    expect(second.now()).toBe(0);
    await first.advance(500);
    expect(first.now()).toBe(1_500);
    expect(second.now()).toBe(0);
    expect(second.pending()).toStrictEqual([]);
  });

  it('[new] a fake clock can be used wherever a Clock is expected', () => {
    const clock = fakeClock({ now: 42 });
    expectAssignable<Clock, FakeClock>();
    expect(readNow(clock)).toBe(42);
  });

  it('[new] a virtual sleep stays pending until the clock reaches its deadline', async () => {
    const clock = fakeClock();
    const log: string[] = [];
    const sleeping = record(clock, MINUTE, log, 'woke');
    await flush();
    await clock.advance(MINUTE - 1);
    await flush();
    expect(log).toStrictEqual([]);
    expect(clock.pending()).toStrictEqual([MINUTE]);
    await clock.advance(1);
    await sleeping;
    expect(log).toStrictEqual(['woke']);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[new] sleepers wake in deadline order and equal deadlines wake in registration order', async () => {
    const clock = fakeClock();
    const log: string[] = [];
    const sleepers = [
      record(clock, 300, log, 'late'),
      record(clock, 100, log, 'first-at-100'),
      record(clock, 200, log, 'middle'),
      record(clock, 100, log, 'second-at-100'),
    ];
    await clock.advance(1_000);
    await Promise.all(sleepers);
    expect(log).toStrictEqual(['first-at-100', 'second-at-100', 'middle', 'late']);
  });

  it('[new] pending lists the absolute deadlines in time order', async () => {
    const clock = fakeClock({ now: 1_000 });
    const log: string[] = [];
    const sleepers = [record(clock, 2 * MINUTE, log, 'a'), record(clock, MINUTE, log, 'b')];
    expect(clock.pending()).toStrictEqual([1_000 + MINUTE, 1_000 + 2 * MINUTE]);
    await clock.advance(MINUTE);
    expect(clock.pending()).toStrictEqual([1_000 + 2 * MINUTE]);
    await clock.advance(MINUTE);
    await Promise.all(sleepers);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[new] an aborted sleep rejects with the signal reason and its deadline leaves pending', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const reason = new Error('stop');
    const log: string[] = [];
    const aborted = early(clock.sleep(MINUTE, { signal: controller.signal }));
    const other = record(clock, 2 * MINUTE, log, 'other');
    expect(clock.pending()).toStrictEqual([MINUTE, 2 * MINUTE]);
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    expect(clock.pending()).toStrictEqual([2 * MINUTE]);
    await clock.advance(3 * MINUTE);
    await other;
    expect(log).toStrictEqual(['other']);
  });

  it('[new] an already aborted signal rejects with the reason at once and arms nothing', async () => {
    const reason = new Error('already');
    const signal = AbortSignal.abort(reason);
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ sleep: mode });
      await expect(clock.sleep(MINUTE, { signal })).rejects.toBe(reason);
      expect(clock.pending()).toStrictEqual([]);
    }
  });

  it('[new] set to a later time wakes due sleepers and moves now', async () => {
    const clock = fakeClock({ now: 1_000 });
    const log: string[] = [];
    const due = record(clock, 100, log, 'due');
    const notDue = record(clock, 10 * MINUTE, log, 'not-due');
    await clock.setTime(1_500);
    await due;
    expect(clock.now()).toBe(1_500);
    expect(log).toStrictEqual(['due']);
    expect(clock.pending()).toStrictEqual([1_000 + 10 * MINUTE]);
    await clock.advance(10 * MINUTE);
    await notDue;
  });

  it('[new] monotonic follows the virtual movement and not the host time', async () => {
    const clock = fakeClock();
    const start = clock.monotonic();
    await flush();
    expect(clock.monotonic() - start).toBe(0);
    await clock.advance(1_000);
    expect(clock.monotonic() - start).toBe(1_000);
    await clock.setTime(500);
    expect(clock.now()).toBe(500);
    expect(clock.monotonic() - start).toBe(1_000);
    await clock.setTime(1_000);
    expect(clock.monotonic() - start).toBe(1_500);
  });

  it('[new] a start that is not finite and a movement that is invalid throw a RangeError', () => {
    expect(() => fakeClock({ now: Number.NaN })).toThrow(RangeError);
    const clock = fakeClock({ now: 42 });
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid clock movements must throw synchronously
    expect(() => clock.advance(-1)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid clock movements must throw synchronously
    expect(() => clock.advance(Number.NaN)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid clock movements must throw synchronously
    expect(() => clock.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid clock movements must throw synchronously
    expect(() => clock.setTime(Number.NaN)).toThrow(RangeError);
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid clock movements must throw synchronously
    expect(() => clock.setTime(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    expect(clock.now()).toBe(42);
  });

  it('[new] in real mode now stays pinned while the sleep is a real host wait', async () => {
    const clock = fakeClock({ now: 5_000, sleep: 'real' });
    const began = performance.now();
    const sleeping = early(clock.sleep(30));
    expect(clock.pending()).toStrictEqual([]);
    await sleeping;
    expect(performance.now() - began).toBeGreaterThanOrEqual(25);
    expect(clock.now()).toBe(5_000);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[new] a sleep of 0, below 0 or NaN never creates a virtual timer in either mode', async () => {
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ now: 7, sleep: mode });
      // eslint-disable-next-line @typescript-eslint/promise-function-async -- Promise.all observes the original tracked sleeps
      const sleeps = [0, -1, Number.NaN].map((ms) => early(clock.sleep(ms)));
      expect(clock.pending()).toStrictEqual([]);
      await Promise.all(sleeps);
      expect(clock.pending()).toStrictEqual([]);
      expect(clock.now()).toBe(7);
    }
  });

  it('[new] a fake clock given to run wakes an op that sleeps once the clock advances', async () => {
    const clock = fakeClock();
    const target = op('sleeper')(async (ctx) => {
      await ctx.sleep(10 * MINUTE);
      return 'woke';
    });
    const pending = early(run(target, {}, { clock }));
    await flush();
    expect(clock.pending()).toStrictEqual([10 * MINUTE]);
    await clock.advance(10 * MINUTE);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'woke' });
  });

  it('[FCK-01] pending() returns a fresh array on each call that no later change alters @DL-250', async () => {
    const clock = fakeClock();
    const sleeping = early(clock.sleep(MINUTE));
    const first = clock.pending();
    const second = clock.pending();
    first.push(7);
    expect(second).not.toBe(first);
    expect(second).toStrictEqual([MINUTE]);
    await clock.advance(MINUTE);
    await sleeping;
    expect(second).toStrictEqual([MINUTE]);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[FCK-02] a virtual sleep(0) resolves on the next settle turn without a move or a host timer @DL-250', async () => {
    const clock = fakeClock({ now: 5_000 });
    const timers = trackTimers();
    try {
      const log: string[] = [];
      const sleeping = early(record(clock, 0, log, 'woke'));
      expect(clock.pending()).toStrictEqual([]);
      await flush();
      expect(log).toStrictEqual(['woke']);
      await sleeping;
      expect(timers.created()).toBe(0);
    } finally {
      timers.restore();
    }
    expect(clock.pending()).toStrictEqual([]);
    expect([clock.now(), clock.monotonic()]).toStrictEqual([5_000, 0]);
  });

  it('[FCK-03] [regression] a virtual sleep(0) with an aborted signal rejects with the reason and leaves no listener @DL-250', async () => {
    const clock = fakeClock();
    const reason = new Error('stop');
    const before = abortController();
    before.abort(reason);
    await expect(clock.sleep(0, { signal: before.signal })).rejects.toBe(reason);
    expect(abortListenerCount(before.signal)).toBe(0);
    const during = abortController();
    const sleeping = early(clock.sleep(0, { signal: during.signal }));
    during.abort(reason);
    await expect(sleeping).rejects.toBe(reason);
    expect(abortListenerCount(during.signal)).toBe(0);
    const quiet = abortController();
    await clock.sleep(0, { signal: quiet.signal });
    expect(abortListenerCount(quiet.signal)).toBe(0);
  });

  it('[FCK-04] pending() is empty after a virtual sleep(0) with a signal resolves or aborts @DL-250', async () => {
    const clock = fakeClock();
    await clock.sleep(0, { signal: abortController().signal });
    expect(clock.pending()).toStrictEqual([]);
    const reason = new Error('stop');
    const before = abortController();
    before.abort(reason);
    await expect(clock.sleep(0, { signal: before.signal })).rejects.toBe(reason);
    expect(clock.pending()).toStrictEqual([]);
    const controller = abortController();
    const sleeping = early(clock.sleep(0, { signal: controller.signal }));
    expect(clock.pending()).toStrictEqual([]);
    controller.abort(reason);
    await expect(sleeping).rejects.toBe(reason);
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[FCK-06] [regression] a virtual sleep below 0 or NaN still waits on one host timer @DL-250', async () => {
    const clock = fakeClock();
    for (const ms of [-1, Number.NaN]) {
      const timers = trackTimers();
      try {
        const sleeping = early(clock.sleep(ms));
        expect(timers.created()).toBe(1);
        await sleeping;
      } finally {
        timers.restore();
      }
    }
  });
});
