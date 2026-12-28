import { all, run, unreachable } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { limiter } from '../src/index.ts';
import type { LimiterAlgorithm } from '../src/index.ts';
import {
  after,
  answeringStore,
  asItIs,
  brokenStore,
  memoryStore,
  missing,
  probeOf,
  probeWrapped,
  rejects,
  unreadable,
} from './support/limiter.ts';
import type { Answer, Answers, Probe, Seen } from './support/limiter.ts';
import { flush } from './support/ops.ts';
import { abortable } from './support/retry.ts';

const ALGORITHMS: readonly LimiterAlgorithm[] = ['token-bucket', 'fixed-window'];

type Read = Answer<string | undefined>;

function readAfter(clock: Probe['clock'], ms: number, answer: Read = asItIs): Read {
  return after(async () => {
    await clock.advance(ms);
  }, answer);
}

describe('schedule/limiter store', () => {
  it('[LMS-01] the state is written under exactly the key and read back on the next call', async () => {
    const key = 'user:1 / é';
    const { calls: storeCalls, map, store } = memoryStore();
    const { calls } = probeOf({ limit: 2, window: 1000, store, key });
    expect(await calls(1)).toStrictEqual(['ok']);
    expect(storeCalls).toStrictEqual([
      ['get', key],
      ['set', key, 1000],
    ]);
    expect([...map.keys()]).toStrictEqual([key]);
    const oneUsed = map.get(key) ?? unreachable('the limiter wrote no state');
    expect((): unknown => JSON.parse(oneUsed)).not.toThrow();
    expect(await calls(2)).toStrictEqual(['ok', 500]);
    map.set(key, oneUsed);
    expect(await calls(2)).toStrictEqual(['ok', 500]);
  });

  it('[LMS-02] two limiter values on one store and one key share one budget', async () => {
    const { store } = memoryStore();
    const first = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    const second = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await first.calls(1)).toStrictEqual(['ok']);
    expect(await second.calls(2)).toStrictEqual(['ok', 500]);
    expect(await first.calls(1)).toStrictEqual([500]);
    expect(first.runs()).toBe(1);
    expect(second.runs()).toBe(1);
  });

  it('[B-rateLimit-misc02-13] two keys on one store, also a key plus a suffix, do not touch each other', async () => {
    const { map, store } = memoryStore();
    const keys = ['a', 'b', 'a:1'];
    for (const key of keys) {
      const { calls } = probeOf({ limit: 1, window: 1000, store, key });
      expect(await calls(2)).toStrictEqual(['ok', 1000]);
    }
    expect([...map.keys()]).toStrictEqual(keys);
    for (const key of keys) {
      const { calls } = probeOf({ limit: 1, window: 1000, store, key });
      expect(await calls(1)).toStrictEqual([1000]);
    }
  });

  it('[LMS-03] the error of a stored budget carries exactly its key', async () => {
    const { store } = memoryStore();
    const { calls, rejected } = probeOf({ limit: 2, window: 1000, store, key: 'user:1' });
    expect(await calls(2)).toStrictEqual(['ok', 'ok']);
    const error = await rejected();
    expect(error.key).toBe('user:1');
    expect(error.toJSON()).toStrictEqual({
      name: 'RateLimitExceeded',
      key: 'user:1',
      retryAfter: 500,
      limit: 2,
      remaining: 0,
    });
  });

  it('[LMS-04] a get that rejects is decided in memory', async () => {
    const { breakGet, calls: storeCalls, store } = brokenStore();
    breakGet('rejects');
    const { calls, rejected } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    expect((await rejected()).key).toBe('a');

    const shared = limiter({ limit: 1, window: 1000, store, key: 'a' });
    const one = probeWrapped(shared);
    const other = probeWrapped(shared, one.clock);
    expect(await one.calls(1)).toStrictEqual(['ok']);
    expect(await other.calls(1)).toStrictEqual([1000]);
    expect(other.runs()).toBe(0);
    expect(storeCalls).toStrictEqual([]);
  });

  it('[LMS-05] a get that throws is decided in memory', async () => {
    const { breakGet, calls: storeCalls, store } = brokenStore();
    breakGet('throws');
    const { calls } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    expect(storeCalls).toStrictEqual([]);
  });

  it('[LMS-06] a store whose get or set cannot be looked up is decided in memory', async () => {
    const noGet = brokenStore();
    noGet.breakGet('lookup-throws');
    const first = probeOf({ limit: 2, window: 1000, store: noGet.store, key: 'a' });
    expect(await first.calls(3)).toStrictEqual(['ok', 'ok', 500]);
    expect(noGet.map.size).toBe(0);
    const noSet = brokenStore();
    noSet.breakSet('lookup-throws');
    const second = probeOf({ limit: 2, window: 1000, store: noSet.store, key: 'a' });
    expect(await second.calls(3)).toStrictEqual(['ok', 'ok', 500]);
    expect(noSet.map.size).toBe(0);
  });

  it('[LMS-07] a set that rejects after a good get charges the memory once', async () => {
    const { breakSet, heal, store } = brokenStore();
    const { calls } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await calls(1)).toStrictEqual(['ok']);
    breakSet('rejects');
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    heal();
    expect(await calls(2)).toStrictEqual(['ok', 500]);
  });

  it('[LMS-08] a set that throws after a good get charges the memory once', async () => {
    const { breakSet, heal, store } = brokenStore();
    const { calls } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await calls(1)).toStrictEqual(['ok']);
    breakSet('throws');
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    heal();
    expect(await calls(2)).toStrictEqual(['ok', 500]);
  });

  it('[LMS-09] a value that the limiter cannot read is decided in memory', async () => {
    const stateOf = async (algorithm: LimiterAlgorithm): Promise<string> => {
      const { map, store } = memoryStore();
      const { calls } = probeOf({ limit: 2, window: 1000, algorithm, store, key: 'a' });
      expect(await calls(1)).toStrictEqual(['ok']);
      return map.get('a') ?? unreachable('the limiter wrote no state');
    };
    const rows: readonly (readonly [LimiterAlgorithm, string, number])[] = [
      ['token-bucket', 'not json', 500],
      ['token-bucket', 'null', 500],
      ['token-bucket', '[]', 500],
      ['token-bucket', JSON.stringify({ used: -1, at: 0 }), 500],
      ['token-bucket', JSON.stringify({ used: 1.5, at: 0 }), 500],
      ['token-bucket', await stateOf('fixed-window'), 500],
      ['fixed-window', 'not json', 1000],
      ['fixed-window', 'null', 1000],
      ['fixed-window', '[]', 1000],
      ['fixed-window', JSON.stringify({ count: -1, start: 0 }), 1000],
      ['fixed-window', JSON.stringify({ count: 0.5, start: 0 }), 1000],
      ['fixed-window', await stateOf('token-bucket'), 1000],
    ];
    for (const [algorithm, text, retryAfter] of rows) {
      const { map, store } = memoryStore();
      map.set('a', text);
      const { calls } = probeOf({ limit: 2, window: 1000, algorithm, store, key: 'a' });
      expect(await calls(3)).toStrictEqual(['ok', 'ok', retryAfter]);
      expect(map.get('a')).toBe(text);
    }
  });

  it('[LMS-10] a missing entry is a full budget and is written to the store', async () => {
    const { calls: storeCalls, map, store } = memoryStore();
    const { calls } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    expect(storeCalls).toStrictEqual([
      ['get', 'a'],
      ['set', 'a', 1000],
      ['get', 'a'],
      ['set', 'a', 1000],
      ['get', 'a'],
    ]);
    map.delete('a');
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    expect([...map.keys()]).toStrictEqual(['a']);
  });

  it('[LMS-11] the first call after the store answers again uses the store', async () => {
    const { breakGet, calls: storeCalls, heal, store } = brokenStore();
    const { calls } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await calls(1)).toStrictEqual(['ok']);
    breakGet('rejects');
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    heal();
    expect(await calls(2)).toStrictEqual(['ok', 500]);
    expect(storeCalls).toStrictEqual([
      ['get', 'a'],
      ['set', 'a', 1000],
      ['get', 'a'],
      ['set', 'a', 1000],
      ['get', 'a'],
    ]);
  });

  it('[LMS-12] a second outage goes on with the counters of the first one', async () => {
    const { breakGet, heal, store } = brokenStore();
    const { calls } = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    breakGet('rejects');
    expect(await calls(1)).toStrictEqual(['ok']);
    heal();
    expect(await calls(3)).toStrictEqual(['ok', 'ok', 500]);
    breakGet('rejects');
    expect(await calls(2)).toStrictEqual(['ok', 500]);
  });

  it('[LMS-13] a Map that answers without a promise works', async () => {
    const store = new Map<string, string>();
    const first = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await first.calls(1)).toStrictEqual(['ok']);
    expect([...store.keys()]).toStrictEqual(['a']);
    const second = probeOf({ limit: 2, window: 1000, store, key: 'a' });
    expect(await second.calls(2)).toStrictEqual(['ok', 500]);
  });

  it('[LMS-14] the ttl hint of set is the window, rounded up', async () => {
    for (const [window, ttl] of [
      [3000, 3000],
      [1000.2, 1001],
    ] as const) {
      const { calls: storeCalls, store } = memoryStore();
      const { calls } = probeOf({ limit: 2, window, store, key: 'a' });
      expect(await calls(1)).toStrictEqual(['ok']);
      expect(storeCalls).toStrictEqual([
        ['get', 'a'],
        ['set', 'a', ttl],
      ]);
    }
  });

  it('[LMS-15] the state of a fixed window goes through the store', async () => {
    const { map, store } = memoryStore();
    const options = {
      limit: 2,
      window: 1000,
      algorithm: 'fixed-window',
      store,
      key: 'a',
    } as const;
    const first = probeOf(options);
    expect(await first.calls(1)).toStrictEqual(['ok']);
    expect([...map.keys()]).toStrictEqual(['a']);
    const second = probeOf(options);
    await second.clock.advance(400);
    expect(await second.calls(2)).toStrictEqual(['ok', 600]);
    expect(await first.calls(1)).toStrictEqual([1000]);
    await second.clock.advance(600);
    expect(await second.calls(3)).toStrictEqual(['ok', 'ok', 1000]);
  });

  it('[LMS-16] five parallel calls on a limit of three run three times', async () => {
    const { store } = memoryStore();
    const { call, clock, limited, runs } = probeOf({ limit: 3, window: 3000, store, key: 'a' });
    const outcome = await run(all([limited, limited, limited, limited, limited]), {}, { clock });
    expect(outcome.kind === 'failure' && outcome.error.toJSON()).toStrictEqual({
      name: 'RateLimitExceeded',
      key: 'a',
      retryAfter: 1000,
      limit: 3,
      remaining: 0,
    });
    expect(runs()).toBe(3);
    expect(await call()).toBe(1000);

    const spread = memoryStore();
    const shared = limiter({ limit: 3, window: 3000, store: spread.store, key: 'a' });
    const one = probeWrapped(shared, clock);
    const other = probeWrapped(shared, clock);
    const mixed = await run(
      all([one.limited, other.limited, one.limited, other.limited, one.limited]),
      {},
      { clock },
    );
    expect(mixed.kind === 'failure' && mixed.error.name).toBe('RateLimitExceeded');
    expect(one.runs() + other.runs()).toBe(3);
    expect(await one.call()).toBe(1000);
    expect(await other.call()).toBe(1000);
  });

  it('[LMS-17] a rejected call writes nothing to the store', async () => {
    const { calls: storeCalls, map, store } = memoryStore();
    const { calls, clock } = probeOf({ limit: 1, window: 1000, store, key: 'a' });
    expect(await calls(1)).toStrictEqual(['ok']);
    const drained = map.get('a') ?? unreachable('the limiter wrote no state');
    await clock.advance(400);
    expect(await calls(3)).toStrictEqual([600, 600, 600]);
    expect(map.get('a')).toBe(drained);
    expect(storeCalls).toStrictEqual([
      ['get', 'a'],
      ['set', 'a', 1000],
      ['get', 'a'],
      ['get', 'a'],
      ['get', 'a'],
    ]);
  });

  it('[LMS-18] an abort while the call waits for its store turn takes no token', async () => {
    const gate = Promise.withResolvers<undefined>();
    const { store } = memoryStore(gate.promise);
    const { call, calls, clock, limited, runs } = probeOf({
      limit: 2,
      window: 1000,
      store,
      key: 'a',
    });
    const first = call();
    await flush();
    const host = abortable(limited, clock);
    const stopped = host.start();
    await flush();
    host.abort('halt');
    gate.resolve(undefined);
    expect(await stopped).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(await first).toBe('ok');
    expect(runs()).toBe(1);
    expect(await calls(2)).toStrictEqual(['ok', 500]);
  });

  it('[LMS-19] wait works with a store', async () => {
    const { calls: storeCalls, store } = memoryStore();
    const { call, calls, clock, runs } = probeOf({
      limit: 1,
      window: 1000,
      wait: true,
      store,
      key: 'a',
    });
    expect(await calls(1)).toStrictEqual(['ok']);
    const pending = call();
    await flush();
    expect(clock.pending()).toStrictEqual([1000]);
    expect(runs()).toBe(1);
    await clock.advance(1000);
    expect(runs()).toBe(2);
    expect(await pending).toBe('ok');
    expect(storeCalls).toStrictEqual([
      ['get', 'a'],
      ['set', 'a', 1000],
      ['get', 'a'],
      ['get', 'a'],
      ['set', 'a', 1000],
    ]);
  });

  it('[LMS-20] a slow read is decided at the time when it ends', async () => {
    for (const algorithm of ALGORITHMS) {
      for (const delay of [400, 1000, 1100]) {
        const clock = fakeClock();
        const { store } = answeringStore({ get: [asItIs, readAfter(clock, delay)] });
        const { calls } = probeOf({ algorithm, store, key: 'a', limit: 1, window: 1000 }, clock);
        expect(await calls(2)).toStrictEqual(['ok', delay === 400 ? 600 : 'ok']);
      }
    }
  });

  it('[LMS-21] a waiter with a slow read wakes when the token is back', async () => {
    for (const algorithm of ALGORITHMS) {
      const clock = fakeClock();
      const gate = Promise.withResolvers<undefined>();
      const late: Read = after(async () => {
        await gate.promise;
      }, asItIs);
      const { store } = answeringStore({ get: [asItIs, late] });
      const options = { algorithm, store, key: 'a', limit: 1, window: 1000, wait: true };
      const { call, runs } = probeOf(options, clock);
      expect(await call()).toBe('ok');
      const pending = call();
      await flush();
      await clock.advance(400);
      gate.resolve(undefined);
      await flush();
      expect(clock.pending()).toStrictEqual([1000]);
      expect(runs()).toBe(1);
      await clock.advance(600);
      expect(runs()).toBe(2);
      expect(await pending).toBe('ok');
    }
  });

  it('[LMS-22] an abort during the read writes nothing and takes no token', async () => {
    const answers: readonly Read[] = [asItIs, rejects, unreadable];
    for (const algorithm of ALGORITHMS) {
      for (const answer of answers) {
        const gate = Promise.withResolvers<undefined>();
        const held: Read = after(async () => {
          await gate.promise;
        }, answer);
        const { calls: storeCalls, store } = answeringStore({ get: [held, answer] });
        const options = { algorithm, store, key: 'a', limit: 1, window: 1000, wait: true };
        const { call, clock, limited, runs } = probeOf(options);
        const host = abortable(limited, clock);
        const pending = host.start();
        await flush();
        host.abort('halt');
        gate.resolve(undefined);
        expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
        expect(runs()).toBe(0);
        expect(storeCalls.some(([method]) => method === 'set')).toBe(false);
        const next = call();
        await flush();
        expect(clock.pending()).toStrictEqual([]);
        expect(await next).toBe('ok');
        expect(runs()).toBe(1);
      }
    }
  });

  it('[LMS-23] two calls together spend one token when one store call fails', async () => {
    const rows: readonly (readonly [Answers, number])[] = [
      [{ get: [rejects] }, 0],
      [{ get: [asItIs, rejects] }, 1],
      [{ get: [unreadable] }, 0],
      [{ get: [asItIs, unreadable] }, 1],
      [{ set: [rejects] }, 0],
    ];
    for (const algorithm of ALGORITHMS) {
      for (const [answers, sets] of rows) {
        const { calls: storeCalls, store } = answeringStore(answers);
        const wrap = limiter({ algorithm, store, key: 'a', limit: 1, window: 1000 });
        const first = probeWrapped(wrap);
        const second = probeWrapped(wrap, first.clock);
        expect(await Promise.all([first.call(), second.call()])).toStrictEqual(['ok', 1000]);
        expect([first.runs(), second.runs()]).toStrictEqual([1, 0]);
        expect(storeCalls.filter(([method]) => method === 'set')).toHaveLength(sets);
      }
    }
  });

  it('[LMS-24] five calls together on a limit of three run three times when the store fails in between', async () => {
    const { calls: storeCalls, store } = answeringStore({
      get: [asItIs, rejects, asItIs, rejects],
    });
    const { call, calls, runs } = probeOf({ limit: 3, window: 3000, store, key: 'a' });
    const seen = await Promise.all([call(), call(), call(), call(), call()]);
    expect(seen).toStrictEqual(['ok', 'ok', 'ok', 1000, 1000]);
    expect(runs()).toBe(3);
    expect(storeCalls.map(([method]) => method)).toStrictEqual(['get', 'set', 'get', 'set', 'get']);
    expect(await calls(2)).toStrictEqual(['ok', 1000]);
  });

  it('[LMS-25] a waiter behind a call that fell back sleeps until the shared token is back', async () => {
    for (const algorithm of ALGORITHMS) {
      const { store } = answeringStore({ get: [rejects] });
      const options = { algorithm, store, key: 'a', limit: 1, window: 1000, wait: true };
      const { call, clock, runs } = probeOf(options);
      const pair = Promise.all([call(), call()]);
      await flush();
      expect(runs()).toBe(1);
      expect(clock.pending()).toStrictEqual([1000]);
      await clock.advance(1000);
      expect(runs()).toBe(2);
      expect(await pair).toStrictEqual(['ok', 'ok']);
    }
  });

  it('[LMS-26] calls together on a working store follow the window of the store', async () => {
    const clock = fakeClock();
    const { store } = answeringStore({ get: [asItIs, asItIs, readAfter(clock, 1)] });
    const options = { limit: 2, window: 1000, algorithm: 'fixed-window', store, key: 'a' } as const;
    const { call } = probeOf(options, clock);
    expect(await call()).toBe('ok');
    await clock.advance(999);
    const seen = await Promise.all([call(), call(), call(), call()]);
    expect(seen).toStrictEqual(['ok', 'ok', 'ok', 1000]);
  });

  it('[LMS-27] a queue that passes the end of a fixed window keeps the limit when it changes between store and memory', async () => {
    const switches: readonly (readonly [Read, Read])[] = [
      [asItIs, rejects],
      [asItIs, unreadable],
      [rejects, asItIs],
      [unreadable, asItIs],
    ];
    for (const [early, late] of switches) {
      const clock = fakeClock();
      const { store } = answeringStore({
        get: [
          early,
          early,
          readAfter(clock, 1, early),
          early,
          late,
          readAfter(clock, 999, late),
          readAfter(clock, 1, late),
        ],
      });
      const options = {
        limit: 2,
        window: 1000,
        algorithm: 'fixed-window',
        store,
        key: 'a',
      } as const;
      const { call, runs } = probeOf(options, clock);
      expect(await call()).toBe('ok');
      await clock.advance(999);
      const seen = await Promise.all([call(), call(), call(), call(), call(), call()]);
      expect(seen).toStrictEqual(['ok', 'ok', 'ok', 1000, 1, 'ok']);
      expect(clock.now()).toBe(2000);
      expect(runs()).toBe(5);
    }
  });

  it('[LMS-28] a store that loses its entry in a queue does not give a new budget', async () => {
    for (const algorithm of ALGORITHMS) {
      const clock = fakeClock();
      const { calls: storeCalls, store } = answeringStore({
        get: [asItIs, readAfter(clock, 400, missing), readAfter(clock, 600, rejects)],
      });
      const options = { algorithm, store, key: 'a', limit: 1, window: 1000 };
      const { call, runs } = probeOf(options, clock);
      expect(await Promise.all([call(), call(), call()])).toStrictEqual(['ok', 600, 'ok']);
      expect(runs()).toBe(2);
      expect(storeCalls.filter(([method]) => method === 'set')).toHaveLength(1);
    }
  });

  it('[LMS-29] an entry that is missing again and again in a queue leaves one budget', async () => {
    const rows: readonly (readonly [LimiterAlgorithm, number, readonly Seen[]])[] = [
      ['token-bucket', 1, ['ok', 1000, 1000]],
      ['fixed-window', 1, ['ok', 1000, 1000]],
      ['token-bucket', 2, ['ok', 'ok', 500]],
      ['fixed-window', 2, ['ok', 'ok', 1000]],
    ];
    for (const [algorithm, limit, expected] of rows) {
      const { calls: storeCalls, store } = answeringStore({ get: [asItIs, missing, missing] });
      const { call, runs } = probeOf({ algorithm, store, key: 'a', limit, window: 1000 });
      expect(await Promise.all([call(), call(), call()])).toStrictEqual(expected);
      expect(runs()).toBe(limit);
      expect(storeCalls.filter(([method]) => method === 'set')).toHaveLength(limit);
    }
  });

  it('[LMS-30] calls together keep the window that another limiter started on the same store', async () => {
    for (const now of [0, 1000.1]) {
      const clock = fakeClock({ now });
      const gate = Promise.withResolvers<undefined>();
      const late: Read = after(async () => {
        await gate.promise;
      }, asItIs);
      const { map, store } = answeringStore({ get: [asItIs, late, readAfter(clock, 990)] });
      const shared = { limit: 2, window: 1000, algorithm: 'fixed-window', key: 'a' } as const;
      const { call } = probeOf({ ...shared, store }, clock);
      const other = probeOf({ ...shared, store: map }, clock);
      const pending = Promise.all([call(), call(), call(), call(), call()]);
      await flush();
      await clock.advance(1000);
      expect(await other.call()).toBe('ok');
      await clock.advance(10);
      gate.resolve(undefined);
      expect(await pending).toStrictEqual(['ok', 'ok', 'ok', 'ok', 1000]);
    }
  });

  it('[LMS-31] calls together on a working store get each token that the bucket earned', async () => {
    const clock = fakeClock();
    const later = readAfter(clock, 500);
    const { store } = answeringStore({ get: [asItIs, later, later, later, later, later, later] });
    const { call } = probeOf({ limit: 3, window: 3000, store, key: 'a' }, clock);
    expect(await call()).toBe('ok');
    const seen = await Promise.all([call(), call(), call(), call(), call(), call()]);
    expect(seen).toStrictEqual(['ok', 'ok', 'ok', 'ok', 500, 'ok']);
  });

  it('[LMS-32] a clock that goes back before a queue leaves one budget for store and memory', async () => {
    const waits = [
      ['token-bucket', 500],
      ['fixed-window', 1000],
    ] as const;
    const rows: readonly Answers[] = [
      { get: [asItIs, rejects, asItIs, rejects] },
      { get: [asItIs, unreadable, asItIs, unreadable] },
      { get: [rejects, asItIs, rejects, asItIs] },
      { get: [unreadable, asItIs, unreadable, asItIs] },
      { get: [asItIs, asItIs, asItIs, rejects], set: [asItIs, rejects] },
    ];
    for (const [algorithm, retryAfter] of waits) {
      for (const now of [1000, 1100]) {
        for (const answers of rows) {
          const { store } = answeringStore(answers);
          const options = { algorithm, store, key: 'a', limit: 2, window: 1000 };
          const { call, clock, runs } = probeOf(options, fakeClock({ now }));
          expect(await call()).toBe('ok');
          await clock.setTime(0);
          const seen = await Promise.all([call(), call(), call()]);
          expect(seen).toStrictEqual(['ok', 'ok', retryAfter]);
          expect(runs()).toBe(3);
        }
      }
    }
  });

  it('[LMS-33] calls together on a working store keep its window after the clock went back [regression]', async () => {
    const clock = fakeClock({ now: 1000 });
    const { store } = answeringStore({
      get: [asItIs, asItIs, readAfter(clock, 1100), readAfter(clock, 400)],
    });
    const options = { limit: 3, window: 1000, algorithm: 'fixed-window', store, key: 'a' } as const;
    const { call } = probeOf(options, clock);
    expect(await call()).toBe('ok');
    await clock.setTime(500);
    const seen = await Promise.all([call(), call(), call(), call(), call(), call()]);
    expect(seen).toStrictEqual(['ok', 'ok', 'ok', 'ok', 'ok', 1000]);
  });

  it('[LMS-34] a queue opens the next budget when it is due at a fraction of a millisecond', async () => {
    const dues = [
      [1_700_000_000_000, 1000.00048828125],
      [1000, 1.4],
    ] as const;
    const paths: readonly (readonly [Read, Read])[] = [
      [asItIs, asItIs],
      [rejects, rejects],
      [asItIs, rejects],
      [rejects, asItIs],
    ];
    for (const algorithm of ALGORITHMS) {
      for (const [now, window] of dues) {
        for (const [early, late] of paths) {
          const clock = fakeClock({ now });
          const { store } = answeringStore({ get: [early, readAfter(clock, window, late)] });
          const { call } = probeOf({ algorithm, store, key: 'a', limit: 1, window }, clock);
          expect(await Promise.all([call(), call()])).toStrictEqual(['ok', 'ok']);
        }
      }
    }
  });

  it('[LMS-35] a queue opens no budget at a reading before the due time', async () => {
    const rows = [
      { now: 1_700_000_000_000, window: 1000, early: 1000 - 2 ** -11 },
      { now: 2 ** 52, window: 3, early: 2 },
    ];
    const paths: readonly (readonly [Read, Read])[] = [
      [asItIs, asItIs],
      [rejects, rejects],
      [asItIs, rejects],
      [rejects, asItIs],
    ];
    for (const algorithm of ALGORITHMS) {
      for (const { now, window, early } of rows) {
        for (const [first, second] of paths) {
          const clock = fakeClock({ now });
          const { store } = answeringStore({ get: [first, readAfter(clock, early, second)] });
          const { call, runs } = probeOf({ algorithm, store, key: 'a', limit: 1, window }, clock);
          expect(await Promise.all([call(), call()])).toStrictEqual(['ok', 1]);
          expect(runs()).toBe(1);
        }
      }
    }
  });
});
