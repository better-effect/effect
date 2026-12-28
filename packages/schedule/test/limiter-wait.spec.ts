import { run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { limiter } from '../src/index.ts';
import { probeOf, probeWrapped } from './support/limiter.ts';
import { driven, flush, scripted, succeed } from './support/ops.ts';
import { abortable } from './support/retry.ts';

describe('schedule/limiter wait', () => {
  it('[LMW-01] wait sleeps for retryAfter on the run clock and then runs the op', async () => {
    const { call, calls, clock, runs } = probeOf({ limit: 1, window: 1000, wait: true });
    expect(await calls(1)).toStrictEqual(['ok']);
    await clock.advance(400);
    const pending = call();
    await flush();
    expect(clock.pending()).toStrictEqual([1000]);
    await clock.advance(599);
    expect(runs()).toBe(1);
    await clock.advance(1);
    expect(runs()).toBe(2);
    expect(await pending).toBe('ok');
    expect(clock.pending()).toStrictEqual([]);
  });

  it('[LMW-02] wait never fails with RateLimitExceeded', async () => {
    const { call, clock, runs } = probeOf({ limit: 1, window: 1000, wait: true });
    const work = Promise.all([call(), call(), call(), call()]);
    expect(await driven(clock, work, 100)).toStrictEqual(['ok', 'ok', 'ok', 'ok']);
    expect(runs()).toBe(4);
  });

  it('[LMW-03] a waiter sleeps again when another call took the token', async () => {
    const { call, calls, clock, runs } = probeOf({ limit: 1, window: 1000, wait: true });
    expect(await calls(1)).toStrictEqual(['ok']);
    const work = Promise.all([call(), call()]);
    await flush();
    expect(clock.pending()).toStrictEqual([1000, 1000]);
    await clock.advance(1000);
    expect(runs()).toBe(2);
    expect(clock.pending()).toStrictEqual([2000]);
    await clock.advance(1000);
    expect(runs()).toBe(3);
    expect(await work).toStrictEqual(['ok', 'ok']);
  });

  it('[LMW-04] wait works with a fixed window', async () => {
    const { call, calls, clock, runs } = probeOf({
      limit: 2,
      window: 1000,
      algorithm: 'fixed-window',
      wait: true,
    });
    expect(await calls(2)).toStrictEqual(['ok', 'ok']);
    await clock.advance(400);
    const pending = call();
    await flush();
    expect(clock.pending()).toStrictEqual([1000]);
    expect(runs()).toBe(2);
    await clock.advance(600);
    expect(runs()).toBe(3);
    expect(await pending).toBe('ok');
  });

  it('[LMW-05] an abort during the wait ends the run as aborted, the op does not run and the next token is still there', async () => {
    const { call, calls, clock, limited, runs } = probeOf({ limit: 1, window: 1000, wait: true });
    expect(await calls(1)).toStrictEqual(['ok']);
    const host = abortable(limited, clock);
    const stopped = host.start();
    await flush();
    expect(clock.pending()).toStrictEqual([1000]);
    host.abort('halt');
    expect(await stopped).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(clock.pending()).toStrictEqual([]);
    expect(runs()).toBe(1);
    await clock.advance(1000);
    expect(runs()).toBe(1);
    const next = call();
    await flush();
    expect(clock.pending()).toStrictEqual([]);
    expect(await next).toBe('ok');
    expect(runs()).toBe(2);
  });

  it('[LMW-06] a signal that is already aborted takes no token', async () => {
    for (const wait of [true, false]) {
      const clock = fakeClock();
      const { call, limited, runs } = probeOf({ limit: 1, window: 1000, wait }, clock);
      const outcome = await run(limited, {}, { clock, signal: AbortSignal.abort('gone') });
      expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'gone' });
      expect(runs()).toBe(0);
      const next = call();
      await flush();
      expect(clock.pending()).toStrictEqual([]);
      expect(await next).toBe('ok');
      expect(runs()).toBe(1);
    }
  });

  it('[LMW-07] wait false acts as wait left out', async () => {
    for (const options of [
      { limit: 1, window: 1000 },
      { limit: 1, window: 1000, wait: false },
    ]) {
      const { call, clock, runs } = probeOf(options);
      expect(await call()).toBe('ok');
      const second = call();
      await flush();
      expect(clock.pending()).toStrictEqual([]);
      expect(await second).toBe(1000);
      expect(runs()).toBe(1);
    }
  });

  it('[LMW-08] an abort just after the start takes no token', async () => {
    for (const algorithm of ['token-bucket', 'fixed-window'] as const) {
      const options = { algorithm, limit: 1, window: 1000, wait: true };
      const { call, clock, limited, runs } = probeOf(options);
      const host = abortable(limited, clock);
      const stopped = host.start();
      host.abort('halt');
      expect(await stopped).toStrictEqual({ kind: 'aborted', reason: 'halt' });
      expect(runs()).toBe(0);
      const next = call();
      await flush();
      expect(clock.pending()).toStrictEqual([]);
      expect(await next).toBe('ok');
      expect(runs()).toBe(1);
    }
  });

  it('[LMW-09] an abort at the moment when a waiter wakes takes no token', async () => {
    for (const algorithm of ['token-bucket', 'fixed-window'] as const) {
      const options = { algorithm, limit: 1, window: 1000, wait: true };
      const { call, clock, limited, runs } = probeOf(options);
      expect(await call()).toBe('ok');
      const host = abortable(limited, clock);
      const stopped = host.start();
      await flush();
      expect(clock.pending()).toStrictEqual([1000]);
      const moved = clock.advance(1000);
      host.abort('halt');
      await moved;
      expect(await stopped).toStrictEqual({ kind: 'aborted', reason: 'halt' });
      expect(runs()).toBe(1);
      const next = call();
      await flush();
      expect(clock.pending()).toStrictEqual([]);
      expect(await next).toBe('ok');
      expect(runs()).toBe(2);
    }
  });

  it('[LMW-10] a call that is aborted by the target of another call takes no token', async () => {
    for (const algorithm of ['token-bucket', 'fixed-window'] as const) {
      const wrap = limiter({ algorithm, limit: 2, window: 1000 });
      const { calls, clock, limited, runs } = probeWrapped(wrap);
      const host = abortable(limited, clock);
      const first = scripted(() => {
        host.abort('halt');
        return succeed('ran');
      });
      const [, stopped] = await Promise.all([run(wrap(first.op), {}, { clock }), host.start()]);
      expect(stopped).toStrictEqual({ kind: 'aborted', reason: 'halt' });
      expect([first.runs(), runs()]).toStrictEqual([1, 0]);
      expect(await calls(1)).toStrictEqual(['ok']);
      expect(runs()).toBe(1);
    }
  });
});
