import { all, run, unreachable } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { limiter } from '../src/index.ts';
import type { LimiterAlgorithm } from '../src/index.ts';
import { brokenStore, memoryStore, probeOf, probeWrapped } from './support/limiter.ts';
import { flush } from './support/ops.ts';
import { abortable } from './support/retry.ts';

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
      ['token-bucket', JSON.stringify({ tokens: -1, credit: 0, at: 0 }), 500],
      ['token-bucket', JSON.stringify({ tokens: 1.5, credit: 0, at: 0 }), 500],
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
    expect(clock.pending).toStrictEqual([1000]);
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
});
