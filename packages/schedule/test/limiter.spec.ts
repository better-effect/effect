import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { RateLimitExceeded, limiter } from '../src/index.ts';
import { probeOf, probeWrapped } from './support/limiter.ts';
import { failWith, scripted, succeed } from './support/ops.ts';
import { Busy } from './support/retry.ts';

describe('schedule/limiter', () => {
  it('[LMR-01] limit calls at one instant all run the op', async () => {
    const { calls, clock, runs } = probeOf({ limit: 3, window: 3000 });
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 'ok']);
    expect(runs()).toBe(3);
    expect(clock.now()).toBe(0);
  });

  it('[LMR-02] after one, two and three admitted calls 2, 1 and 0 more are admitted', async () => {
    const one = probeOf({ limit: 3, window: 3000 });
    expect(await one.calls(1)).toStrictEqual(['ok']);
    expect(await one.calls(4)).toStrictEqual(['ok', 'ok', 1000, 1000]);
    const two = probeOf({ limit: 3, window: 3000 });
    expect(await two.calls(2)).toStrictEqual(['ok', 'ok']);
    expect(await two.calls(3)).toStrictEqual(['ok', 1000, 1000]);
    const three = probeOf({ limit: 3, window: 3000 });
    expect(await three.calls(3)).toStrictEqual(['ok', 'ok', 'ok']);
    expect(await three.calls(2)).toStrictEqual([1000, 1000]);
  });

  it('[LMR-03] a call on an empty bucket fails at once with limit and remaining 0 and the op does not run', async () => {
    const { calls, clock, rejected, runs } = probeOf({ limit: 2, window: 1000 });
    expect(await calls(2)).toStrictEqual(['ok', 'ok']);
    const error = await rejected();
    expect(error).toBeInstanceOf(RateLimitExceeded);
    expect(error.name).toBe('RateLimitExceeded');
    expect(error.retryAfter).toBe(500);
    expect(error.limit).toBe(2);
    expect(error.remaining).toBe(0);
    expect(runs()).toBe(2);
    expect(clock.now()).toBe(0);
    expect(clock.pending).toStrictEqual([]);
  });

  it('[B-rateLimit-misc02-05] five per 300000 ms gives retryAfter 1000 after 59000 ms and 500 after 59500 ms', async () => {
    const { call, calls, clock } = probeOf({ limit: 5, window: 300_000 });
    expect(await calls(5)).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'ok']);
    await clock.advance(59_000);
    expect(await call()).toBe(1000);
    await clock.advance(500);
    expect(await call()).toBe(500);
  });

  it('[LMR-04] three per 1000 ms gives retryAfter 334 and admits a call after 334 ms', async () => {
    const { calls, clock } = probeOf({ limit: 3, window: 1000 });
    expect(await calls(4)).toStrictEqual(['ok', 'ok', 'ok', 334]);
    await clock.advance(333);
    expect(await calls(1)).toStrictEqual([1]);
    await clock.advance(1);
    expect(await calls(2)).toStrictEqual(['ok', 333]);
  });

  it('[LMR-05] tokens come back one by one while time passes', async () => {
    const { calls, clock } = probeOf({ limit: 3, window: 3000 });
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 'ok']);
    await clock.advance(999);
    expect(await calls(1)).toStrictEqual([1]);
    await clock.advance(1);
    expect(await calls(2)).toStrictEqual(['ok', 1000]);
    await clock.advance(2000);
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 1000]);
  });

  it('[LMR-06] a long idle time gives limit calls and no more', async () => {
    const { calls, clock } = probeOf({ limit: 3, window: 3000 });
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 'ok']);
    await clock.advance(1_000_500);
    expect(await calls(5)).toStrictEqual(['ok', 'ok', 'ok', 1000, 1000]);
  });

  it('[B-rateLimit-misc02-12] rejections at 0, 59000 and 59500 ms leave the admission at 60000 ms', async () => {
    const { calls, clock, runs } = probeOf({ limit: 5, window: 300_000 });
    expect(await calls(7)).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'ok', 60_000, 60_000]);
    await clock.advance(59_000);
    expect(await calls(3)).toStrictEqual([1000, 1000, 1000]);
    await clock.advance(500);
    expect(await calls(2)).toStrictEqual([500, 500]);
    await clock.advance(500);
    expect(await calls(2)).toStrictEqual(['ok', 60_000]);
    expect(runs()).toBe(6);
  });

  it('[LMR-07] a fixed window admits 2, 1 and 0 more after one, two and three calls', async () => {
    const one = probeOf({ limit: 3, window: 3000, algorithm: 'fixed-window' });
    expect(await one.calls(1)).toStrictEqual(['ok']);
    expect(await one.calls(4)).toStrictEqual(['ok', 'ok', 3000, 3000]);
    const two = probeOf({ limit: 3, window: 3000, algorithm: 'fixed-window' });
    expect(await two.calls(2)).toStrictEqual(['ok', 'ok']);
    expect(await two.calls(3)).toStrictEqual(['ok', 3000, 3000]);
    const three = probeOf({ limit: 3, window: 3000, algorithm: 'fixed-window' });
    expect(await three.calls(3)).toStrictEqual(['ok', 'ok', 'ok']);
    expect(await three.calls(2)).toStrictEqual([3000, 3000]);
  });

  it('[LMR-08] a fixed window starts at its first call and ends window ms later', async () => {
    const { calls, clock } = probeOf({ limit: 2, window: 1000, algorithm: 'fixed-window' });
    await clock.advance(250);
    expect(await calls(1)).toStrictEqual(['ok']);
    await clock.advance(400);
    expect(await calls(2)).toStrictEqual(['ok', 600]);
    await clock.advance(599);
    expect(await calls(1)).toStrictEqual([1]);
    await clock.advance(1);
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 1000]);
  });

  it('[LMR-09] rejections do not move the end of a fixed window', async () => {
    const { calls, clock, runs } = probeOf({ limit: 1, window: 1000, algorithm: 'fixed-window' });
    expect(await calls(2)).toStrictEqual(['ok', 1000]);
    await clock.advance(400);
    expect(await calls(2)).toStrictEqual([600, 600]);
    await clock.advance(300);
    expect(await calls(1)).toStrictEqual([300]);
    await clock.advance(300);
    expect(await calls(2)).toStrictEqual(['ok', 1000]);
    expect(runs()).toBe(2);
  });

  it('[LMR-10] two limiter values without a store do not share a budget', async () => {
    const options = { limit: 1, window: 1000 };
    const clock = fakeClock();
    const first = probeOf(options, clock);
    const second = probeOf(options, clock);
    expect(await first.calls(2)).toStrictEqual(['ok', 1000]);
    expect(await second.calls(2)).toStrictEqual(['ok', 1000]);
    expect(await first.calls(1)).toStrictEqual([1000]);

    const shared = limiter(options);
    const one = probeWrapped(shared, clock);
    const other = probeWrapped(shared, clock);
    expect(await one.calls(1)).toStrictEqual(['ok']);
    expect(await other.calls(1)).toStrictEqual([1000]);
    expect(other.runs()).toBe(0);
  });

  it('[LMR-11] without a store the error has no key, also not in toJSON', async () => {
    const { calls, rejected } = probeOf({ limit: 2, window: 1000 });
    expect(await calls(2)).toStrictEqual(['ok', 'ok']);
    const error = await rejected();
    expect('key' in error).toBe(false);
    expect(error.toJSON()).toStrictEqual({
      name: 'RateLimitExceeded',
      retryAfter: 500,
      limit: 2,
      remaining: 0,
    });
  });

  it('[LMR-12] a failure of the op passes through and uses a token', async () => {
    const clock = fakeClock();
    const busy = new Busy();
    const subject = scripted(() => failWith(busy));
    const limited = limiter({ limit: 1, window: 1000 })(subject.op);
    const first = await run(limited, {}, { clock });
    expect(first.kind === 'failure' && first.error).toBe(busy);
    const second = await run(limited, {}, { clock });
    expect(second.kind === 'failure' && second.error.name).toBe('RateLimitExceeded');
    expect(subject.runs()).toBe(1);
  });

  it('[LMR-13] an admitted call returns the value of the op unchanged', async () => {
    const values = [{ id: 7 }, { id: 8 }];
    const subject = scripted((attempt) => succeed(values[attempt - 1]));
    const limited = limiter({ limit: 2, window: 1000 })(subject.op);
    const first = await run(limited);
    expect(first).toStrictEqual({ kind: 'ok', value: { id: 7 } });
    expect(first.kind === 'ok' && first.value).toBe(values[0]);
    const second = await run(limited);
    expect(second.kind === 'ok' && second.value).toBe(values[1]);
  });

  it('[LMR-14] a clock that goes back admits no extra call and retryAfter includes that time', async () => {
    const bucket = probeOf({ limit: 2, window: 1000 }, fakeClock({ now: 5000 }));
    expect(await bucket.calls(1)).toStrictEqual(['ok']);
    await bucket.clock.setTime(4000);
    expect(await bucket.calls(2)).toStrictEqual(['ok', 1500]);
    await bucket.clock.setTime(6000);
    expect(await bucket.calls(3)).toStrictEqual(['ok', 'ok', 500]);

    const options = { limit: 2, window: 1000, algorithm: 'fixed-window' } as const;
    const period = probeOf(options, fakeClock({ now: 5000 }));
    expect(await period.calls(1)).toStrictEqual(['ok']);
    await period.clock.setTime(4000);
    expect(await period.calls(2)).toStrictEqual(['ok', 2000]);
    await period.clock.setTime(6000);
    expect(await period.calls(3)).toStrictEqual(['ok', 'ok', 1000]);
  });

  it('[LMR-15] a fractional window gives a whole retryAfter of 1 or more', async () => {
    const short = probeOf({ limit: 1, window: 0.5 });
    expect(await short.calls(2)).toStrictEqual(['ok', 1]);
    const bucket = probeOf({ limit: 2, window: 1000.5 });
    expect(await bucket.calls(3)).toStrictEqual(['ok', 'ok', 501]);
    await bucket.clock.advance(501);
    expect(await bucket.calls(2)).toStrictEqual(['ok', 500]);
    const period = probeOf({ limit: 1, window: 1000.5, algorithm: 'fixed-window' });
    expect(await period.calls(2)).toStrictEqual(['ok', 1001]);
  });

  it('[LMR-16] the largest safe limit admits calls and a very large window does not overflow', async () => {
    const wide = probeOf({ limit: Number.MAX_SAFE_INTEGER, window: 1000 });
    expect(await wide.calls(2)).toStrictEqual(['ok', 'ok']);
    await wide.clock.advance(1);
    expect(await wide.calls(1)).toStrictEqual(['ok']);
    const bucket = probeOf({ limit: 2, window: Number.MAX_VALUE });
    expect(await bucket.calls(3)).toStrictEqual(['ok', 'ok', Number.MAX_VALUE / 2]);
    const period = probeOf({ limit: 2, window: Number.MAX_VALUE, algorithm: 'fixed-window' });
    expect(await period.calls(3)).toStrictEqual(['ok', 'ok', Number.MAX_VALUE]);
  });

  function storageModes(): readonly (
    | { readonly store?: undefined; readonly key?: undefined }
    | { readonly store: Map<string, string>; readonly key: string }
  )[] {
    return [{}, { store: new Map<string, string>(), key: 'a' }];
  }

  it('[LMR-17] a fixed window that starts late in time ends when retryAfter says', async () => {
    for (const mode of storageModes()) {
      const { calls, clock } = probeOf(
        { ...mode, limit: 1, window: 1000.0001, algorithm: 'fixed-window' },
        fakeClock({ now: 1_700_000_000_000 }),
      );
      expect(await calls(2)).toStrictEqual(['ok', 1001]);
      await clock.advance(1001);
      expect(await calls(1)).toStrictEqual(['ok']);
    }
    for (const mode of storageModes()) {
      const late = probeOf(
        { ...mode, limit: 1, window: 1000, algorithm: 'fixed-window' },
        fakeClock({ now: Number.MAX_VALUE }),
      );
      expect(await late.calls(2)).toStrictEqual(['ok', 1000]);
    }
  });

  it('[LMR-18] a clock that jumps to the largest time fills the bucket once', async () => {
    for (const mode of storageModes()) {
      const { calls, clock } = probeOf({ ...mode, limit: 2, window: 1000 });
      expect(await calls(2)).toStrictEqual(['ok', 'ok']);
      await clock.setTime(Number.MAX_VALUE);
      expect(await calls(1)).toStrictEqual(['ok']);
      if (mode.store !== undefined) {
        expect(mode.store.get(mode.key)).toBeDefined();
        expect(mode.store.get(mode.key)).not.toContain('null');
      }
      expect(await calls(2)).toStrictEqual(['ok', 500]);
    }
  });

  it('[LMR-19] a partial refill of a very large window gives whole tokens and keeps the rest', async () => {
    for (const mode of storageModes()) {
      const { calls, clock } = probeOf({ ...mode, limit: 4, window: 2 ** 1023 });
      expect(await calls(4)).toStrictEqual(['ok', 'ok', 'ok', 'ok']);
      await clock.setTime(2 ** 1022 + 2 ** 1020);
      expect(await calls(3)).toStrictEqual(['ok', 'ok', 2 ** 1020]);
      await clock.setTime(2 ** 1022 + 2 ** 1021);
      expect(await calls(2)).toStrictEqual(['ok', 2 ** 1021]);
    }
  });

  it('[LMR-20] a very large window and a clock that goes far back give a finite retryAfter', async () => {
    for (const algorithm of ['token-bucket', 'fixed-window'] as const) {
      const { call, clock } = probeOf(
        { algorithm, limit: 1, window: Number.MAX_VALUE },
        fakeClock({ now: Number.MAX_VALUE }),
      );
      expect(await call()).toBe('ok');
      await clock.setTime(0);
      expect(await call()).toBe(Number.MAX_VALUE);
    }
  });

  it('[LMR-21] a start between two whole milliseconds admits the next call when retryAfter says', async () => {
    const rows = [
      ['token-bucket', 1000],
      ['token-bucket', 1000.1],
      ['fixed-window', 1000],
      ['fixed-window', 1000.1],
    ] as const;
    for (const [algorithm, now] of rows) {
      for (const mode of storageModes()) {
        const { calls, clock, runs } = probeOf(
          { ...mode, algorithm, limit: 1, window: 1000 },
          fakeClock({ now }),
        );
        expect(await calls(2)).toStrictEqual(['ok', 1000]);
        await clock.advance(1000);
        expect(await calls(1)).toStrictEqual(['ok']);
        expect(runs()).toBe(2);
      }
    }
  });

  it('[LMR-22] polls on the way leave the admission where the first retryAfter put it', async () => {
    const steps = [30, 1100, 2100, 1769, 1];
    for (const algorithm of ['token-bucket', 'fixed-window'] as const) {
      for (const now of [0.1, 1000.1, 1023.7, 1_700_000_000_000.1]) {
        const { call, clock } = probeOf({ algorithm, limit: 1, window: 5000 }, fakeClock({ now }));
        const seen = [await call(), await call()];
        for (const step of steps) {
          await clock.advance(step);
          seen.push(await call());
        }
        expect(seen).toStrictEqual(['ok', 5000, 4970, 3870, 1770, 1, 'ok']);
      }
    }
  });

  it('[LMR-23] a fractional window and a fractional poll keep the promise of retryAfter', async () => {
    const rows = [
      { algorithm: 'token-bucket', limit: 2, window: 1001 },
      { algorithm: 'fixed-window', limit: 1, window: 500.5 },
    ] as const;
    for (const options of rows) {
      for (const now of [0.1, 0.7, 1000.1, 1023.3, 2047.9]) {
        const { calls, clock, rejected } = probeOf(options, fakeClock({ now }));
        await calls(options.limit);
        await clock.advance(0.5);
        const { retryAfter } = await rejected();
        expect([500, 501]).toContain(retryAfter);
        await clock.advance(retryAfter);
        expect(await calls(1)).toStrictEqual(['ok']);
      }
    }
  });
});
