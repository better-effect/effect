import { describe, expect, it } from '@rstest/core';
import {
  DEFAULT_FAKE_CLOCK_SLEEP,
  DEFAULT_FAKE_CLOCK_START,
  fakeClock,
  op,
  run,
} from '../src/index.ts';
import type { Clock, FakeClock } from '../src/index.ts';
import { expectAssignable } from './support/expect-type.ts';
import { early, flush } from './support/ops.ts';
import { changingOption, hostileObject, withOption } from './support/untyped-options.ts';

const MINUTE = 60_000;

// eslint-disable-next-line @typescript-eslint/promise-function-async -- return the tracked sleep chain without an extra microtask
function record(clock: FakeClock, ms: number, log: string[], name: string): Promise<void> {
  return early(
    clock.sleep(ms).then(() => {
      log.push(name);
    }),
  );
}

function readNow(clock: Clock): number {
  return clock.now();
}

function refusedSleep(got: string): TypeError {
  return new TypeError(`fakeClock: sleep must be 'virtual' or 'real', got ${got}`);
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
    expect(second.pending).toEqual([]);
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
    expect(log).toEqual([]);
    expect(clock.pending).toEqual([MINUTE]);
    await clock.advance(1);
    await sleeping;
    expect(log).toEqual(['woke']);
    expect(clock.pending).toEqual([]);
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
    expect(log).toEqual(['first-at-100', 'second-at-100', 'middle', 'late']);
  });

  it('[new] pending lists the absolute deadlines in time order', async () => {
    const clock = fakeClock({ now: 1_000 });
    const log: string[] = [];
    const sleepers = [record(clock, 2 * MINUTE, log, 'a'), record(clock, MINUTE, log, 'b')];
    expect(clock.pending).toEqual([1_000 + MINUTE, 1_000 + 2 * MINUTE]);
    await clock.advance(MINUTE);
    expect(clock.pending).toEqual([1_000 + 2 * MINUTE]);
    await clock.advance(MINUTE);
    await Promise.all(sleepers);
    expect(clock.pending).toEqual([]);
  });

  it('[new] an aborted sleep rejects with the signal reason and its deadline leaves pending', async () => {
    const clock = fakeClock();
    const controller = new AbortController();
    const reason = new Error('stop');
    const log: string[] = [];
    const aborted = early(clock.sleep(MINUTE, { signal: controller.signal }));
    const other = record(clock, 2 * MINUTE, log, 'other');
    expect(clock.pending).toEqual([MINUTE, 2 * MINUTE]);
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);
    expect(clock.pending).toEqual([2 * MINUTE]);
    await clock.advance(3 * MINUTE);
    await other;
    expect(log).toEqual(['other']);
  });

  it('[new] an already aborted signal rejects with the reason at once and arms nothing', async () => {
    const reason = new Error('already');
    const signal = AbortSignal.abort(reason);
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ sleep: mode });
      await expect(clock.sleep(MINUTE, { signal })).rejects.toBe(reason);
      expect(clock.pending).toEqual([]);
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
    expect(log).toEqual(['due']);
    expect(clock.pending).toEqual([1_000 + 10 * MINUTE]);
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

  it('[FK-01] an unknown sleep throws a TypeError that names sleep, both modes and the value, before now is checked @DL-388', () => {
    const rows: readonly (readonly [unknown, string])[] = [
      ['fast', "'fast'"],
      ['', "''"],
      ['Real', "'Real'"],
      [1, '1'],
      [true, 'boolean'],
      [null, 'null'],
      [{}, 'object'],
    ];
    for (const [value, got] of rows) {
      const build = (): FakeClock => fakeClock(withOption('sleep', value, { now: Number.NaN }));
      expect(build).toThrow(TypeError);
      expect(build).toThrow(refusedSleep(got));
    }
  });

  it('[FK-02] a sleep object with its own toString and Symbol.toPrimitive shows only object and neither method runs @DL-388', () => {
    const hostile = hostileObject();
    expect(() => fakeClock(withOption('sleep', hostile.value))).toThrow(refusedSleep('object'));
    expect(hostile.calls()).toBe(0);
  });

  it('[FK-03] a sleep getter is read once and its first value decides @DL-388', () => {
    const options = changingOption('sleep', 'fast', 'real');
    expect(() => fakeClock(options.value)).toThrow(refusedSleep("'fast'"));
    expect(options.calls()).toBe(1);
  });

  it('[FK-04] [regression] an undefined or missing sleep keeps the virtual default @DL-388', async () => {
    expect(DEFAULT_FAKE_CLOCK_SLEEP).toBe('virtual');
    for (const clock of [fakeClock(), fakeClock(withOption('sleep', undefined))]) {
      const log: string[] = [];
      const sleeping = record(clock, 1_000, log, 'woke');
      await flush();
      expect(log).toEqual([]);
      await clock.advance(1_000);
      expect(log).toEqual(['woke']);
      await sleeping;
    }
  });

  it('[FK-05] [regression] both modes still build a clock and still refuse a now of NaN with a RangeError @DL-388', () => {
    for (const mode of ['virtual', 'real'] as const) {
      expect(fakeClock({ sleep: mode }).now()).toBe(DEFAULT_FAKE_CLOCK_START);
      expect(() => fakeClock({ now: Number.NaN, sleep: mode })).toThrow(RangeError);
    }
  });

  it('[new] in real mode now stays pinned while the sleep is a real host wait', async () => {
    const clock = fakeClock({ now: 5_000, sleep: 'real' });
    const began = performance.now();
    const sleeping = early(clock.sleep(30));
    expect(clock.pending).toEqual([]);
    await sleeping;
    expect(performance.now() - began).toBeGreaterThanOrEqual(25);
    expect(clock.now()).toBe(5_000);
    expect(clock.pending).toEqual([]);
  });

  it('[new] a sleep of 0, below 0 or NaN never creates a virtual timer in either mode', async () => {
    for (const mode of ['virtual', 'real'] as const) {
      const clock = fakeClock({ now: 7, sleep: mode });
      // eslint-disable-next-line @typescript-eslint/promise-function-async -- Promise.all observes the original tracked sleeps
      const sleeps = [0, -1, Number.NaN].map((ms) => early(clock.sleep(ms)));
      expect(clock.pending).toEqual([]);
      await Promise.all(sleeps);
      expect(clock.pending).toEqual([]);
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
    expect(clock.pending).toEqual([10 * MINUTE]);
    await clock.advance(10 * MINUTE);
    expect(await pending).toEqual({ kind: 'ok', value: 'woke' });
  });
});
