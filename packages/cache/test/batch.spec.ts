import { err, ok, run } from '@better-effect/core';
import type { Clock, Op, Result } from '@better-effect/core';
import { cancellation } from '@better-effect/kernel/internal';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { batch } from '../src/index.ts';
import type { BatchLoaderContext, BatchLoaderResult } from '../src/index.ts';
import { MISSING, answerOf, okFor, recording } from './support/batch.ts';
import { call, deferred, flush, throwNow, untilAborted } from './support/ops.ts';

const BOOM = new Error('boom');
const WINDOW_MS = 10;

async function callAll(
  get: (key: number) => Op<string, Error>,
  keys: readonly number[],
): Promise<readonly Result<string, Error>[]> {
  return await Promise.all(keys.map(async (key) => await call(get(key))));
}

function expectSameDefect(outcomes: readonly Result<unknown, unknown>[], defect: unknown): void {
  for (const outcome of outcomes) {
    expect(outcome.kind === 'defect' && outcome.defect).toBe(defect);
  }
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' || typeof value === 'bigint';

const asCount = (value: unknown): number => [value].find(isCount) ?? 0;

function refused(field: 'maxBatch' | 'window', bad: unknown): readonly (readonly number[])[] {
  const { seen, load } = recording();
  const create = (): unknown => batch(load, { [field]: asCount(bad) });
  expect(create).toThrow(RangeError);
  expect(create).toThrow(field === 'window' ? /window/u : /maxBatch/u);
  return seen;
}

describe('cache/batch', () => {
  it('[B-Request-coreother04-22] calls of one tick become one loader call in call order', async () => {
    const { seen, load } = recording();
    const outcomes = await callAll(batch(load), [3, 1, 2]);
    expect(outcomes).toStrictEqual([okFor(3), okFor(1), okFor(2)]);
    expect(seen).toStrictEqual([[3, 1, 2]]);
  });

  it('[BCW-12] B-Request-coreother04-22 a call made after awaited microtasks joins the open window', async () => {
    const { seen, load } = recording();
    const get = batch(load);
    const first = call(get(1));
    await Promise.resolve();
    const second = call(get(2));
    expect(await Promise.all([first, second])).toStrictEqual([okFor(1), okFor(2)]);
    expect(seen).toStrictEqual([[1, 2]]);
  });

  it('[B-Request-coreother04-03] a failure for one key reaches only the callers of that key', async () => {
    const { load } = recording();
    const [bad, good, badAgain] = await callAll(batch(load), [-1, 2, -1]);
    expect(good).toStrictEqual(okFor(2));
    for (const outcome of [bad, badAgain]) {
      expect(outcome?.kind === 'failure' && outcome.error).toBe(MISSING);
    }
  });

  it('[BCW-13] B-Request-coreother04-03 a failure of the whole call reaches every caller', async () => {
    const get = batch<number, string, Error>(async () => await Promise.resolve(err(MISSING)));
    const outcomes = await callAll(get, [1, 2]);
    expect(outcomes).toHaveLength(2);
    for (const outcome of outcomes) {
      expect(outcome.kind === 'failure' && outcome.error).toBe(MISSING);
    }
  });

  it('[BCW-14] B-Request-coreother04-03 a loader that throws gives every caller the same defect', async () => {
    const get = batch<number, string, Error>(() => throwNow(BOOM));
    expectSameDefect(await callAll(get, [1, 2]), BOOM);
  });

  it('[BCW-15] B-Request-coreother04-03 a loader that rejects gives every caller the same defect', async () => {
    const get = batch<number, string, Error>(async () => await Promise.reject(BOOM));
    expectSameDefect(await callAll(get, [1, 2]), BOOM);
  });

  it('[B-Request-coreother04-04] a loader stopped by a signal of its own is a defect, not an abort', async () => {
    const own = new Error('own deadline');
    const get = batch<number, string, Error>(
      async () => await untilAborted(AbortSignal.abort(own)),
    );
    expectSameDefect(await callAll(get, [1, 2]), own);
  });

  async function wrongLength(count: number): Promise<readonly Result<string, Error>[]> {
    const rows = Array.from({ length: count }, () => ok('row'));
    const get = batch<number, string, Error>(async () => await Promise.resolve(rows));
    const outcomes = await callAll(get, [1, 2, 3]);
    for (const outcome of outcomes) {
      const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
      expect(defect).toBeInstanceOf(RangeError);
      expect(String(defect)).toMatch(/\b3\b/u);
      expect(String(defect)).toMatch(new RegExp(`\\b${String(count)}\\b`, 'u'));
    }
    return outcomes;
  }

  it('[BCW-16] B-Request-coreother04-04 too few rows report both lengths', async () => {
    expect(await wrongLength(2)).toHaveLength(3);
  });

  it('[BCW-17] B-Request-coreother04-04 too many rows report both lengths', async () => {
    expect(await wrongLength(4)).toHaveLength(3);
  });

  it('[BCW-37] B-Request-coreother04-04 a short answer leaves the next chunk intact', async () => {
    const seen: (readonly number[])[] = [];
    const get = batch<number, string, Error>(
      async (keys) => {
        seen.push(keys);
        return await Promise.resolve(keys.slice(-1).map((key) => answerOf(key)));
      },
      { maxBatch: 2 },
    );
    const [first, second, third] = await callAll(get, [1, 2, 3]);
    expect(seen).toStrictEqual([[1, 2], [3]]);
    expect(first?.kind === 'defect' && first.defect).toBeInstanceOf(RangeError);
    expect(second?.kind === 'defect' && second.defect).toBeInstanceOf(RangeError);
    expect(third).toStrictEqual(okFor(3));
  });

  it('[BCW-38] B-Request-coreother04-04 a loader can empty its key array after mapping', async () => {
    const get = batch<number, string, Error>(async (keys) => {
      const rows = keys.map((key) => answerOf(key));
      Reflect.set(keys, 'length', 0);
      return await Promise.resolve(rows);
    });
    expect(await callAll(get, [1, 2])).toStrictEqual([okFor(1), okFor(2)]);
  });

  it('[BCW-18] B-Request-coreother04-04 an array with a hole is a TypeError for the callers of that key', async () => {
    const rows: Result<string, Error>[] = [];
    rows[1] = ok('v2');
    const get = batch<number, string, Error>(async () => await Promise.resolve(rows));
    const [hole, good] = await callAll(get, [1, 2]);
    expect(hole?.kind === 'defect' && hole.defect).toBeInstanceOf(TypeError);
    expect(good).toStrictEqual(okFor(2));
  });

  it('[BCW-08] a defect or an aborted result for one key ends only the callers of that key as a defect', async () => {
    const rows: readonly Result<string, Error>[] = [
      { kind: 'defect', defect: BOOM },
      { kind: 'aborted', reason: 'own' },
      ok('v3'),
    ];
    const get = batch<number, string, Error>(async () => await Promise.resolve(rows));
    const [broken, stopped, good] = await callAll(get, [1, 2, 3]);
    expect(broken?.kind === 'defect' && broken.defect).toBe(BOOM);
    expect(stopped).toStrictEqual({ kind: 'defect', defect: 'own' });
    expect(good).toStrictEqual(okFor(3));
  });

  it('[BCW-09] a wrapped defect reaches every caller', async () => {
    const returned: BatchLoaderResult<string, Error> = { kind: 'defect', defect: BOOM };
    const get = batch<number, string, Error>(async () => await Promise.resolve(returned));
    expectSameDefect(await callAll(get, [1, 2]), BOOM);
  });

  it('[BCW-19] a wrapped abort with a live signal is a defect for every caller', async () => {
    const returned: BatchLoaderResult<string, Error> = { kind: 'aborted', reason: 'own' };
    const get = batch<number, string, Error>(async () => await Promise.resolve(returned));
    expectSameDefect(await callAll(get, [1, 2]), 'own');
  });

  it('[B-batch-misc02-01] equal keys are asked once, in first-seen order', async () => {
    const { seen, load } = recording();
    const outcomes = await callAll(batch(load), [1, 1, 2]);
    expect(outcomes).toStrictEqual([okFor(1), okFor(1), okFor(2)]);
    expect(seen).toStrictEqual([[1, 2]]);
  });

  it('[B-Request-coreother04-02] the key option decides which keys are equal', async () => {
    interface UserKey {
      readonly id: number | string;
      readonly from: string;
    }
    const seen: (readonly UserKey[])[] = [];
    const get = batch<UserKey, string>(
      async (keys) => {
        seen.push(keys);
        return await Promise.resolve(keys.map(({ id, from }) => ok(`${String(id)} ${from}`)));
      },
      { key: ({ id }) => id },
    );
    const page = { id: 1, from: 'page' };
    const outcomes = await Promise.all([
      call(get(page)),
      call(get({ id: 1, from: 'menu' })),
      call(get({ id: 2, from: 'menu' })),
      call(get({ id: '1', from: 'search' })),
    ]);
    expect(outcomes).toStrictEqual([
      { kind: 'ok', value: '1 page' },
      { kind: 'ok', value: '1 page' },
      { kind: 'ok', value: '2 menu' },
      { kind: 'ok', value: '1 search' },
    ]);
    expect(seen).toStrictEqual([[page, { id: 2, from: 'menu' }, { id: '1', from: 'search' }]]);
  });

  it('[B-Request-coreother04-01] 26 keys with maxBatch 15 are loaded as 15 and 11, in call order', async () => {
    const { seen, load } = recording();
    const keys = Array.from({ length: 26 }, (_, index) => index);
    const outcomes = await callAll(batch(load, { maxBatch: 15 }), keys);
    expect(outcomes).toStrictEqual(keys.map((key) => okFor(key)));
    expect(seen).toStrictEqual([keys.slice(0, 15), keys.slice(15)]);
  });

  it('[B-Request-coreother04-19] three keys with maxBatch 2 are loaded as 2 and 1', async () => {
    const { seen, load } = recording();
    const outcomes = await callAll(batch(load, { maxBatch: 2 }), [1, 2, 3]);
    expect(outcomes).toStrictEqual([okFor(1), okFor(2), okFor(3)]);
    expect(seen).toStrictEqual([[1, 2], [3]]);
  });

  it('[BCW-02] a window closes on the clock of the first caller, not one ms earlier', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const first = call(get(1), { clock });
    await flush();
    const second = call(get(2), { clock: fakeClock() });
    await clock.advance(WINDOW_MS - 1);
    expect(seen).toStrictEqual([]);
    await clock.advance(1);
    expect(await Promise.all([first, second])).toStrictEqual([okFor(1), okFor(2)]);
    expect(seen).toStrictEqual([[1, 2]]);
  });

  it('[BCW-03] a call made while the loader runs goes into a second loader call', async () => {
    const gate = deferred<undefined>();
    const started = [deferred<undefined>(), deferred<undefined>()];
    const seen: (readonly number[])[] = [];
    const get = batch<number, string, Error>(async (keys) => {
      started[seen.length]?.resolve(undefined);
      seen.push(keys);
      await gate.promise;
      return keys.map((key) => answerOf(key));
    });
    const first = call(get(1));
    await started[0]?.promise;
    const second = call(get(1));
    await started[1]?.promise;
    expect(seen).toStrictEqual([[1], [1]]);
    gate.resolve(undefined);
    expect(await Promise.all([first, second])).toStrictEqual([okFor(1), okFor(1)]);
  });

  it('[BCW-04] each loader call gets its own signal, and the clock and random source of the first caller', async () => {
    const contexts: BatchLoaderContext[] = [];
    const started = [deferred<undefined>(), deferred<undefined>()];
    const gate = deferred<undefined>();
    const get = batch<number, string, Error>(
      async (keys, context) => {
        started[contexts.length]?.resolve(undefined);
        contexts.push(context);
        await gate.promise;
        return keys.map((key) => answerOf(key));
      },
      { maxBatch: 2 },
    );
    const clock = fakeClock();
    const random = (): number => 0.25;
    const one = cancellation();
    const two = cancellation();
    const first = call(get(1), { clock, random, signal: one.signal });
    const second = call(get(2), { clock: fakeClock(), random: () => 0.75, signal: two.signal });
    const third = call(get(3), { clock: fakeClock(), random: () => 0.75 });
    await started[1]?.promise;
    const aborted = (): readonly boolean[] => contexts.map(({ signal }) => signal.aborted);
    expect(contexts.map((context) => context.clock === clock)).toStrictEqual([true, true]);
    expect(contexts.map((context) => context.random === random)).toStrictEqual([true, true]);
    for (const { signal } of contexts) expect(signal).toBeInstanceOf(AbortSignal);
    expect(aborted()).toStrictEqual([false, false]);
    one.abort('one');
    expect(await first).toStrictEqual({ kind: 'aborted', reason: 'one' });
    expect(aborted()).toStrictEqual([false, false]);
    two.abort('two');
    expect(await second).toStrictEqual({ kind: 'aborted', reason: 'two' });
    expect(aborted()).toStrictEqual([true, false]);
    expect(contexts[0]?.signal.reason).toBe('two');
    gate.resolve(undefined);
    expect(await third).toStrictEqual(okFor(3));
  });

  it('[B-Request-coreother04-20] every loader call sees the deps the loader closed over, not those of a caller', async () => {
    const seen: (readonly number[])[] = [];
    const lookupFor = (requestInfo: string): ((key: number) => Op<string>) =>
      batch<number, string>(
        async (keys) => {
          seen.push(keys);
          return await Promise.resolve(keys.map((key) => ok(`${requestInfo} ${String(key)}`)));
        },
        { maxBatch: 2 },
      );
    const get = lookupFor('built');
    const outcomes = await Promise.all(
      [1, 2, 3].map(async (key) => {
        const own = { requestInfo: `caller-${String(key)}` };
        return await run(get(key), own);
      }),
    );
    expect(outcomes).toStrictEqual([
      { kind: 'ok', value: 'built 1' },
      { kind: 'ok', value: 'built 2' },
      { kind: 'ok', value: 'built 3' },
    ]);
    expect(seen).toStrictEqual([[1, 2], [3]]);
  });

  it('[B-Request-coreother04-21] one id under two tenants is two keys with two results', async () => {
    interface TenantKey {
      readonly tenant: string;
      readonly id: number;
    }
    const seen: (readonly TenantKey[])[] = [];
    const get = batch<TenantKey, string>(
      async (keys) => {
        seen.push(keys);
        return await Promise.resolve(keys.map(({ tenant, id }) => ok(`${tenant} ${String(id)}`)));
      },
      { key: ({ tenant, id }) => `${tenant}:${String(id)}` },
    );
    const north = { tenant: 'north', id: 1 };
    const south = { tenant: 'south', id: 1 };
    expect(await Promise.all([call(get(north)), call(get(south))])).toStrictEqual([
      { kind: 'ok', value: 'north 1' },
      { kind: 'ok', value: 'south 1' },
    ]);
    expect(seen).toStrictEqual([[north, south]]);
  });

  it('[BCW-06] refuses maxBatch 0', () => {
    expect(refused('maxBatch', 0)).toStrictEqual([]);
  });
  it('[BCW-20] refuses maxBatch -1', () => {
    expect(refused('maxBatch', -1)).toStrictEqual([]);
  });
  it('[BCW-21] refuses maxBatch 1.5', () => {
    expect(refused('maxBatch', 1.5)).toStrictEqual([]);
  });
  it('[BCW-22] refuses maxBatch NaN', () => {
    expect(refused('maxBatch', Number.NaN)).toStrictEqual([]);
  });
  it('[BCW-23] refuses maxBatch 2n', () => {
    expect(refused('maxBatch', 2n)).toStrictEqual([]);
  });
  it('[BCW-24] refuses window -1', () => {
    expect(refused('window', -1)).toStrictEqual([]);
  });
  it('[BCW-25] refuses window NaN', () => {
    expect(refused('window', Number.NaN)).toStrictEqual([]);
  });
  it('[BCW-26] refuses window Infinity', () => {
    expect(refused('window', Number.POSITIVE_INFINITY)).toStrictEqual([]);
  });
  it('[BCW-27] refuses window 2n', () => {
    expect(refused('window', 2n)).toStrictEqual([]);
  });

  it('[BCW-28] batch accepts maxBatch Infinity and window 0', async () => {
    const { seen, load } = recording();
    const get = batch(load, { maxBatch: Number.POSITIVE_INFINITY, window: 0 });
    expect(await callAll(get, [1, 2])).toStrictEqual([okFor(1), okFor(2)]);
    expect(seen).toStrictEqual([[1, 2]]);
  });

  it('[BCW-07] batch reads each option once, at the call, and keeps it', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const current = { key: (key: number): number | string => key, maxBatch: 2, window: WINDOW_MS };
    const reads = { key: 0, maxBatch: 0, window: 0 };
    const get = batch(load, {
      get key() {
        reads.key += 1;
        return current.key;
      },
      get maxBatch() {
        reads.maxBatch += 1;
        return current.maxBatch;
      },
      get window() {
        reads.window += 1;
        return current.window;
      },
    });
    current.key = () => 'same';
    current.maxBatch = 1;
    current.window = 1000;
    const pending = [1, 2, 3].map(async (key) => await call(get(key), { clock }));
    await flush();
    await clock.advance(WINDOW_MS);
    expect(seen).toStrictEqual([[1, 2], [3]]);
    expect(await Promise.all(pending)).toStrictEqual([okFor(1), okFor(2), okFor(3)]);
    expect(reads).toStrictEqual({ key: 1, maxBatch: 1, window: 1 });
  });

  it('[BCW-10] a key function that throws is a defect for that call only', async () => {
    const { seen, load } = recording();
    const get = batch(load, { key: (key) => (key === 13 ? throwNow(BOOM) : key) });
    const [bad, good] = await callAll(get, [13, 1]);
    expect(bad?.kind === 'defect' && bad.defect).toBe(BOOM);
    expect(good).toStrictEqual(okFor(1));
    expect(seen).toStrictEqual([[1]]);
  });

  it('[BCW-11] a clock that rejects is a defect for that window, and the next call opens a new one', async () => {
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const broken: Clock = {
      now: () => 0,
      sleep: async () => {
        await Promise.reject(BOOM);
      },
    };
    const lost = await Promise.all(
      [1, 2].map(async (key) => await call(get(key), { clock: broken })),
    );
    expectSameDefect(lost, BOOM);
    const clock = fakeClock();
    const next = call(get(3), { clock });
    await flush();
    await clock.advance(WINDOW_MS);
    expect(await next).toStrictEqual(okFor(3));
    expect(seen).toStrictEqual([[3]]);
  });
});
