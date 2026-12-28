import { err, ok, run } from '@better-effect/core';
import type { Clock, Op, Result } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';
import { describe, expect, it } from '@rstest/core';
import { batch } from '../src/index.ts';
import type { BatchLoader, BatchLoaderContext, BatchLoaderResult } from '../src/index.ts';
import { call, deferred, flush, throwNow, untilAborted } from './support/ops.ts';

const MISSING = new Error('missing');
const BOOM = new Error('boom');
const WINDOW_MS = 10;

interface Recording {
  readonly seen: (readonly number[])[];
  readonly load: BatchLoader<number, string, Error>;
}

const textOf = (key: number): string => `v${String(key)}`;

function answerOf(key: number): Result<string, Error> {
  return key < 0 ? err(MISSING) : ok(textOf(key));
}

const okFor = (key: number): Result<string, Error> => ({ kind: 'ok', value: textOf(key) });

function recording(): Recording {
  const seen: (readonly number[])[] = [];
  const load: BatchLoader<number, string, Error> = async (keys) => {
    seen.push(keys);
    return await Promise.resolve(keys.map((key) => answerOf(key)));
  };
  return { seen, load };
}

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

const BAD_MAX_BATCHES: readonly (readonly [string, unknown])[] = Object.freeze([
  ['0', 0],
  ['-1', -1],
  ['1.5', 1.5],
  ['NaN', Number.NaN],
  ['2n', 2n],
]);

const BAD_WINDOWS: readonly (readonly [string, unknown])[] = Object.freeze([
  ['-1', -1],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['2n', 2n],
]);

describe('cache/batch', () => {
  it('[B-Request-coreother04-22] calls of one tick become one loader call in call order', async () => {
    const { seen, load } = recording();
    const outcomes = await callAll(batch(load), [3, 1, 2]);
    expect(outcomes).toEqual([okFor(3), okFor(1), okFor(2)]);
    expect(seen).toEqual([[3, 1, 2]]);
  });

  it('[BATCH478-01] ledger B-Request-coreother04-22: a call made after awaited microtasks joins the open window', async () => {
    const { seen, load } = recording();
    const get = batch(load);
    const first = call(get(1));
    await Promise.resolve();
    const second = call(get(2));
    expect(await Promise.all([first, second])).toEqual([okFor(1), okFor(2)]);
    expect(seen).toEqual([[1, 2]]);
  });

  it('[B-Request-coreother04-03] a failure for one key reaches only the callers of that key', async () => {
    const { load } = recording();
    const [bad, good, badAgain] = await callAll(batch(load), [-1, 2, -1]);
    expect(good).toEqual(okFor(2));
    for (const outcome of [bad, badAgain]) {
      expect(outcome?.kind === 'failure' && outcome.error).toBe(MISSING);
    }
  });

  it('[BATCH478-02] ledger B-Request-coreother04-03: a failure of the whole call reaches every caller', async () => {
    const get = batch<number, string, Error>(async () => await Promise.resolve(err(MISSING)));
    for (const outcome of await callAll(get, [1, 2])) {
      expect(outcome.kind === 'failure' && outcome.error).toBe(MISSING);
    }
  });

  it('[BATCH478-03] ledger B-Request-coreother04-03: a loader that throws gives every caller the same defect', async () => {
    const get = batch<number, string, Error>(() => throwNow(BOOM));
    expectSameDefect(await callAll(get, [1, 2]), BOOM);
  });

  it('[BATCH478-04] ledger B-Request-coreother04-03: a loader that rejects gives every caller the same defect', async () => {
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

  it.each([
    ['short', 2],
    ['long', 4],
  ] as const)(
    '[BATCH478-05] ledger B-Request-coreother04-04: an array that is too %s is a RangeError with both lengths for every caller',
    async (_label, count) => {
      const rows = Array.from({ length: count }, () => ok('row'));
      const get = batch<number, string, Error>(async () => await Promise.resolve(rows));
      for (const outcome of await callAll(get, [1, 2, 3])) {
        const defect = outcome.kind === 'defect' ? outcome.defect : undefined;
        expect(defect).toBeInstanceOf(RangeError);
        expect(String(defect)).toMatch(/\b3\b/u);
        expect(String(defect)).toMatch(new RegExp(`\\b${String(count)}\\b`, 'u'));
      }
    },
  );

  it('[BATCH478-09] ledger B-Request-coreother04-04: an array with a hole is a TypeError for the callers of that key', async () => {
    const rows: Result<string, Error>[] = [];
    rows[1] = ok('v2');
    const get = batch<number, string, Error>(async () => await Promise.resolve(rows));
    const [hole, good] = await callAll(get, [1, 2]);
    expect(hole?.kind === 'defect' && hole.defect).toBeInstanceOf(TypeError);
    expect(good).toEqual(okFor(2));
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
    expect(stopped).toEqual({ kind: 'defect', defect: 'own' });
    expect(good).toEqual(okFor(3));
  });

  it.each([
    ['defect', { kind: 'defect', defect: BOOM }, BOOM],
    ['aborted', { kind: 'aborted', reason: 'own' }, 'own'],
  ] as const)(
    '[BCW-09] one %s result for the whole call ends every caller as a defect',
    async (_label, whole, expected) => {
      const returned: BatchLoaderResult<string, Error> = whole;
      const get = batch<number, string, Error>(async () => await Promise.resolve(returned));
      expectSameDefect(await callAll(get, [1, 2]), expected);
    },
  );

  it('[B-batch-misc02-01] equal keys are asked once, in first-seen order', async () => {
    const { seen, load } = recording();
    const outcomes = await callAll(batch(load), [1, 1, 2]);
    expect(outcomes).toEqual([okFor(1), okFor(1), okFor(2)]);
    expect(seen).toEqual([[1, 2]]);
  });

  it('[B-Request-coreother04-02] the key option decides which keys are equal', async () => {
    interface UserKey {
      readonly id: number;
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
    ]);
    expect(outcomes).toEqual([
      { kind: 'ok', value: '1 page' },
      { kind: 'ok', value: '1 page' },
      { kind: 'ok', value: '2 menu' },
    ]);
    expect(seen).toEqual([[page, { id: 2, from: 'menu' }]]);
  });

  it('[B-Request-coreother04-01] 26 keys with maxBatch 15 are loaded as 15 and 11, in call order', async () => {
    const { seen, load } = recording();
    const keys = Array.from({ length: 26 }, (_, index) => index);
    const outcomes = await callAll(batch(load, { maxBatch: 15 }), keys);
    expect(outcomes).toEqual(keys.map((key) => okFor(key)));
    expect(seen).toEqual([keys.slice(0, 15), keys.slice(15)]);
  });

  it('[B-Request-coreother04-19] three keys with maxBatch 2 are loaded as 2 and 1', async () => {
    const { seen, load } = recording();
    const outcomes = await callAll(batch(load, { maxBatch: 2 }), [1, 2, 3]);
    expect(outcomes).toEqual([okFor(1), okFor(2), okFor(3)]);
    expect(seen).toEqual([[1, 2], [3]]);
  });

  it('[BCW-02] a window closes on the clock of the first caller, not one ms earlier', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const get = batch(load, { window: WINDOW_MS });
    const first = call(get(1), { clock });
    await flush();
    const second = call(get(2), { clock: fakeClock() });
    await clock.advance(WINDOW_MS - 1);
    expect(seen).toEqual([]);
    await clock.advance(1);
    expect(await Promise.all([first, second])).toEqual([okFor(1), okFor(2)]);
    expect(seen).toEqual([[1, 2]]);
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
    expect(seen).toEqual([[1], [1]]);
    gate.resolve(undefined);
    expect(await Promise.all([first, second])).toEqual([okFor(1), okFor(1)]);
  });

  it('[BCW-04] the loader gets a signal and the clock and random source of the first caller', async () => {
    const contexts: BatchLoaderContext[] = [];
    const get = batch<number, string, Error>(async (keys, context) => {
      contexts.push(context);
      return await Promise.resolve(keys.map((key) => answerOf(key)));
    });
    const clock = fakeClock();
    const random = (): number => 0.25;
    await Promise.all([
      call(get(1), { clock, random }),
      call(get(2), { clock: fakeClock(), random: () => 0.75 }),
    ]);
    expect(contexts).toHaveLength(1);
    expect(contexts[0]?.clock).toBe(clock);
    expect(contexts[0]?.random).toBe(random);
    expect(contexts[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(contexts[0]?.signal.aborted).toBe(false);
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
    expect(outcomes).toEqual([
      { kind: 'ok', value: 'built 1' },
      { kind: 'ok', value: 'built 2' },
      { kind: 'ok', value: 'built 3' },
    ]);
    expect(seen).toEqual([[1, 2], [3]]);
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
    expect(await Promise.all([call(get(north)), call(get(south))])).toEqual([
      { kind: 'ok', value: 'north 1' },
      { kind: 'ok', value: 'south 1' },
    ]);
    expect(seen).toEqual([[north, south]]);
  });

  for (const [name, bad] of BAD_MAX_BATCHES) {
    it(`[BCW-06] batch refuses maxBatch ${name} at the call`, () => {
      const { seen, load } = recording();
      const create = (): unknown => batch(load, { maxBatch: asCount(bad) });
      expect(create).toThrow(RangeError);
      expect(create).toThrow(/maxBatch/u);
      expect(seen).toEqual([]);
    });
  }

  for (const [name, bad] of BAD_WINDOWS) {
    it(`[BCW-478-01] BCW-06: batch refuses window ${name} at the call`, () => {
      const { seen, load } = recording();
      const create = (): unknown => batch(load, { window: asCount(bad) });
      expect(create).toThrow(RangeError);
      expect(create).toThrow(/window/u);
      expect(seen).toEqual([]);
    });
  }

  it('[BCW-478-04] BCW-06: batch accepts maxBatch Infinity and window 0', async () => {
    const { seen, load } = recording();
    const get = batch(load, { maxBatch: Number.POSITIVE_INFINITY, window: 0 });
    expect(await callAll(get, [1, 2])).toEqual([okFor(1), okFor(2)]);
    expect(seen).toEqual([[1, 2]]);
  });

  it('[BCW-07] batch keeps the options it was called with', async () => {
    const clock = fakeClock();
    const { seen, load } = recording();
    const options = { key: (key: number): number => key, maxBatch: 2, window: WINDOW_MS };
    const get = batch(load, options);
    Reflect.set(options, 'key', () => 'same');
    Reflect.set(options, 'maxBatch', 1);
    Reflect.set(options, 'window', 1000);
    const pending = [1, 2, 3].map(async (key) => await call(get(key), { clock }));
    await flush();
    await clock.advance(WINDOW_MS);
    expect(seen).toEqual([[1, 2], [3]]);
    expect(await Promise.all(pending)).toEqual([okFor(1), okFor(2), okFor(3)]);
  });

  it('[BCW-10] a key function that throws is a defect for that call only', async () => {
    const { seen, load } = recording();
    const get = batch(load, { key: (key) => (key === 13 ? throwNow(BOOM) : key) });
    const [bad, good] = await callAll(get, [13, 1]);
    expect(bad?.kind === 'defect' && bad.defect).toBe(BOOM);
    expect(good).toEqual(okFor(1));
    expect(seen).toEqual([[1]]);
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
    expect(await next).toEqual(okFor(3));
    expect(seen).toEqual([[3]]);
  });
});
