import { describe, expect, it } from '@rstest/core';
import { op, run, timeout } from '@better-effect/core';
import type { Result } from '@better-effect/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { fakeClock } from '../src/index.ts';
import type { FakeClock } from '../src/index.ts';
import { early, flush, flushAll, untilAborted, watch } from './support/async.ts';

const HOUR = 3_600_000;

function sleeping(ms: number, after: () => void = () => {}) {
  return op('sleeping')(async (ctx) => {
    await ctx.sleep(ms, { signal: ctx.signal });
    after();
    return 'done';
  });
}

function isFakeClock(value: unknown): value is FakeClock {
  return (
    typeof value === 'object' &&
    value !== null &&
    'now' in value &&
    typeof value.now === 'function' &&
    'advance' in value &&
    typeof value.advance === 'function' &&
    'setTime' in value &&
    typeof value.setTime === 'function'
  );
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
    const reading = op('reading')(async (ctx) =>
      Promise.resolve(new Date(ctx.now()).toISOString()),
    );
    const first = await run(reading, {}, { clock });
    expect(first).toStrictEqual({ kind: 'ok', value: '2023-12-31T11:00:00.000Z' });
    await flush();
    expect(await run(reading, {}, { clock })).toStrictEqual({
      kind: 'ok',
      value: '2023-12-31T11:00:00.000Z',
    });
    await clock.advance(1000);
    expect(await run(reading, {}, { clock })).toStrictEqual({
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
    expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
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
      expect(await pending).toStrictEqual({ kind: 'ok', value: 'done' });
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
    await clock.setTime(1000 + 11 * HOUR);
    expect(completed).toBe(true);
    await pending;
  });

  it('[B-TestClock-coreconc05-10] detached methods work', async () => {
    const clock = fakeClock({ now: 7 });
    const { advance } = clock;
    const copy = { ...clock };
    const inherited: unknown = Object.create(clock);
    const child = isFakeClock(inherited)
      ? inherited
      : throwNow(new Error('the object made from the clock is not a clock'));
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
          await ctx.sleep(1000, { signal: ctx.signal });
          counter.n += 1;
        }
      });
    const first = fakeClock();
    const byAdvance = { n: 0 };
    watch(run(loop(byAdvance), {}, { clock: first }));
    await flush();
    await first.advance(5000);
    expect(byAdvance.n).toBe(5);

    const second = fakeClock();
    const bySet = { n: 0 };
    watch(run(loop(bySet), {}, { clock: second }));
    await flush();
    await second.setTime(5000);
    expect(bySet.n).toBe(5);

    const third = fakeClock();
    const nested = { n: 0 };
    const child = op('child')(async (ctx) => {
      await ctx.sleep(1000, { signal: ctx.signal });
      nested.n += 1;
    });
    const parent = op('parent')(async (ctx) => {
      for (;;) {
        await ctx.use(child);
      }
    });
    watch(run(parent, {}, { clock: third }));
    await flush();
    await third.advance(5000);
    expect(nested.n).toBe(5);
  });

  it('[B-TestClock-coreconc05-01] pending() lists absolute deadlines, soonest first', async () => {
    const clock = fakeClock({ now: 5_000 });
    watch(clock.sleep(2 * 60_000));
    watch(clock.sleep(60_000));
    expect(clock.pending()).toStrictEqual([65_000, 125_000]);
    await clock.advance(60_000);
    expect(clock.now()).toBe(65_000);
    expect(clock.monotonic()).toBe(60_000);
    expect(clock.pending()).toStrictEqual([125_000]);
  });

  it('[B-TestClock-coreconc05-03] an aborted sleep disappears', async () => {
    const clock = fakeClock();
    const controller = abortController();
    const reason = new Error('stop');
    const seen: number[] = [];
    const sleeper = early(clock.sleep(60_000, { signal: controller.signal }));
    async function observeWake(): Promise<void> {
      await clock.sleep(90_000);
      seen.push(clock.now());
    }
    const observer = early(observeWake());
    expect(clock.pending()).toContain(60_000);
    controller.abort(reason);
    await expect(sleeper).rejects.toBe(reason);
    expect(clock.pending()).not.toContain(60_000);
    await clock.advance(120_000);
    await observer;
    expect(seen).not.toContain(60_000);
  });

  it('[B-TestClock-coreconc05-04] a finished timeout clears its timer', async () => {
    const clock = fakeClock();
    const quick = op('quick')(async () => Promise.resolve(5));
    expect(await run(timeout(quick, 60_000), {}, { clock })).toStrictEqual({
      kind: 'ok',
      value: 5,
    });
    expect(clock.pending()).toStrictEqual([]);
    const stops: number[] = [];
    async function recordStop(): Promise<void> {
      await clock.sleep(100_000);
      stops.push(clock.now());
    }
    const watcher = early(recordStop());
    await clock.advance(120_000);
    await watcher;
    expect(stops).toStrictEqual([100_000]);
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
    const controller = abortController();
    const reason = new Error('abort reason');
    const pending: Promise<Result<never, never>> = early(
      run(target, {}, { clock, signal: controller.signal }),
    );
    const watcher = watch(pending);
    await flush();
    controller.abort(reason);
    await flushAll();
    expect(log).toStrictEqual(['cleanup started']);
    expect(watcher.isDone()).toBe(false);
    await clock.advance(1000);
    expect(log).toStrictEqual(['cleanup started', 'cleanup finished']);
    expect(await pending).toStrictEqual({ kind: 'aborted', reason });
  });
});
