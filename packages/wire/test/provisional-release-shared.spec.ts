import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { flushAll, gate } from './support/async.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire, failingRelease } from './support/resources.ts';
import type { Res } from './support/resources.ts';
import { FLUSHES, count, gated, label, marking, tolerate } from './support/provisional-log.ts';

describe('wire/provisional-release', () => {
  it('[PA-10] [regression] the same disposable returned again is kept and released once, at the disposal of the wiring', async () => {
    const log: string[] = [];
    const configGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly config: string }) => {
        runs += 1;
        await tolerate(() => deps.config);
        return shared;
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    configGate.resolve();
    assertOk(await pending);
    expect(runs).toBe(2);
    expect(shared.live).toBe(true);
    expect(log).toStrictEqual(['acquire shared', 'outcome']);
    await app[Symbol.asyncDispose]();
    expect(log.slice(2)).toStrictEqual(['release shared']);
  });

  it('[PA-10] [regression] the same disposable returned on three attempts is kept and released once', async () => {
    const log: string[] = [];
    const secondGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly first: string; readonly second: string }) => {
        runs += 1;
        await tolerate(() => deps.first);
        await tolerate(() => deps.second);
        return shared;
      },
      first: async () => {
        await flushAll();
        return 'first';
      },
      second: async () => {
        await secondGate.promise;
        return 'second';
      },
    });
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    secondGate.resolve();
    assertOk(await pending);
    expect(runs).toBe(3);
    expect(log).toStrictEqual(['acquire shared', 'outcome']);
    await app[Symbol.asyncDispose]();
    expect(log.slice(2)).toStrictEqual(['release shared']);
  });

  it('[PA-11] [regression] a sibling closes the build while a provisional attempt runs, and its throwing disposal keeps the sibling outcome', async () => {
    const log: string[] = [];
    const lateGate = gate();
    const configGate = gate();
    const boom = new Error('boom');
    const app = wire({
      earlier: () => acquire(log, 'earlier'),
      client: async (deps: { readonly config: string }) => {
        await tolerate(() => deps.config);
        await lateGate.promise;
        return failingRelease(log, 'client 1', new Error('dispose failed'));
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
      boom: (): string => assert.fail(boom),
    });
    const pending = marking(log, run(app));
    await flushAll();
    expect(defectOf(await pending)).toBe(boom);
    lateGate.resolve();
    await flushAll(FLUSHES);
    configGate.resolve();
    await flushAll(FLUSHES);
    expect(log.filter((line) => line === 'release client 1')).toHaveLength(1);
    expect(log.indexOf('release earlier')).toBeGreaterThan(-1);
  });

  it('[PA-12] the build closes while a dropped value is being released, and every dropped value is released once, in order', async () => {
    const log: string[] = [];
    const firstGate = gate();
    const secondGate = gate();
    const firstDisposal = gate();
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly first: string; readonly second: string }) => {
        runs += 1;
        const attempt = runs;
        await tolerate(() => deps.first);
        await tolerate(() => deps.second);
        if (attempt === 1) return gated(log, 'client 1', firstDisposal);
        return acquire(log, label('client', attempt));
      },
      first: async () => {
        await firstGate.promise;
        return 'first';
      },
      second: async () => {
        await secondGate.promise;
        return 'second';
      },
    });
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    firstGate.resolve();
    await flushAll(FLUSHES);
    secondGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('release start client 1');
    const disposing = app[Symbol.asyncDispose]();
    expect(reasonOf(await pending)).toMatchObject({
      name: 'WireDisposedError',
      message: 'wire: disposed',
    });
    firstDisposal.resolve();
    await disposing;
    expect(count(log, 'release client 1')).toBe(1);
    expect(count(log, 'release client 2')).toBe(1);
    expect(log.indexOf('release client 1')).toBeLessThan(log.indexOf('release client 2'));
  });

  it('[PA-13] [regression] a dropped value that became another key is released once, at the disposal of the wiring', async () => {
    const log: string[] = [];
    const configGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly config: Res }) => {
        runs += 1;
        await tolerate(() => deps.config);
        return runs === 1 ? shared : acquire(log, 'client');
      },
      config: async () => {
        await configGate.promise;
        return shared;
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    configGate.resolve();
    const outcome = assertOk(await pending);
    expect(outcome.config).toBe(shared);
    expect(outcome.client.name).toBe('client');
    expect(count(log, 'release shared')).toBe(0);
    await app[Symbol.asyncDispose]();
    expect(count(log, 'release shared')).toBe(1);
    expect(count(log, 'release client')).toBe(1);
  });

  it('[PA-13] [regression] a dropped value that became another key is released once when a sibling closes the build', async () => {
    const log: string[] = [];
    const configGate = gate();
    const boomGate = gate();
    const boom = new Error('boom');
    const shared = acquire(log, 'shared');
    const app = wire({
      client: async (deps: { readonly config: Res }) => {
        await tolerate(() => deps.config);
        return shared;
      },
      config: async () => {
        await configGate.promise;
        return shared;
      },
      boom: async (): Promise<string> => {
        await boomGate.promise;
        return assert.fail(boom);
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    configGate.resolve();
    await flushAll(FLUSHES);
    boomGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    await flushAll(FLUSHES);
    expect(count(log, 'release shared')).toBe(1);
  });

  it('[PA-14] [regression] one object dropped by two entries is released once, at the end of the build', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const shared = acquire(log, 'shared');
    let aRuns = 0;
    let bRuns = 0;
    const app = wire({
      a: async (deps: { readonly later: string }) => {
        aRuns += 1;
        await tolerate(() => deps.later);
        return aRuns === 1 ? shared : 'a';
      },
      b: async (deps: { readonly later: string }) => {
        bRuns += 1;
        await tolerate(() => deps.later);
        return bRuns === 1 ? shared : 'b';
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    laterGate.resolve();
    assertOk(await pending);
    expect(log).toStrictEqual(['acquire shared', 'release shared', 'outcome']);
  });
});
