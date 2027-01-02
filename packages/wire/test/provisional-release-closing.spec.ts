/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { flushAll, gate, watch } from './support/async.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';
import { FLUSHES, count, label, marking, tolerate } from './support/provisional-log.ts';

describe('wire/provisional-release', () => {
  it('[PA-15] [regression] a value that one entry retains after another entry dropped it is not released while the build runs', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const retainGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: async (deps: { readonly later: string }) => {
        runs += 1;
        await tolerate(() => deps.later);
        log.push(label('a run', runs));
        return runs === 1 ? shared : 'a';
      },
      b: async () => {
        await retainGate.promise;
        return shared;
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('a run 2');
    retainGate.resolve();
    const outcome = assertOk(await pending);
    expect(outcome.b).toBe(shared);
    expect(shared.live).toBe(true);
    expect(count(log, 'release shared')).toBe(0);
    await app[Symbol.asyncDispose]();
    expect(count(log, 'release shared')).toBe(1);
  });

  it('[PA-15] [regression] two final keys that return a dropped value keep one registration at the position of the first', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const firstGate = gate();
    const middleGate = gate();
    const lastGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: async (deps: { readonly later: string }) => {
        runs += 1;
        await tolerate(() => deps.later);
        log.push(label('a run', runs));
        return runs === 1 ? shared : 'a';
      },
      b: async () => {
        await firstGate.promise;
        return shared;
      },
      middle: async () => {
        await middleGate.promise;
        return acquire(log, 'middle');
      },
      c: async () => {
        await lastGate.promise;
        return shared;
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('a run 2');
    firstGate.resolve();
    await flushAll(FLUSHES);
    middleGate.resolve();
    await flushAll(FLUSHES);
    lastGate.resolve();
    const outcome = assertOk(await pending);
    expect(outcome.b).toBe(shared);
    expect(outcome.c).toBe(shared);
    expect(shared.live).toBe(true);
    expect(count(log, 'release shared')).toBe(0);
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line.startsWith('release '))).toStrictEqual([
      'release middle',
      'release shared',
    ]);
  });

  it('[PA-16] [regression] a value dropped, then stored under another key, then closed over is released once in total', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const boomGate = gate();
    const boom = new Error('boom');
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: async (deps: { readonly later: string }) => {
        runs += 1;
        await tolerate(() => deps.later);
        return runs === 1 ? shared : 'a';
      },
      third: async () => {
        await flushAll();
        return shared;
      },
      boom: async (): Promise<string> => {
        await boomGate.promise;
        return assert.fail(boom);
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    boomGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(count(log, 'release shared')).toBe(1);
  });

  it('[PA-17] [regression] the build is closed with the reason of a final throw before a dropped value is released', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const throwGate = gate();
    const disposal = gate();
    const boom = new Error('boom');
    const seen: { aborted?: boolean; reason?: unknown } = {};
    let runs = 0;
    const app = wire({
      client: async (
        deps: { readonly later: string },
        { signal }: FactoryContext,
      ): Promise<AsyncDisposable | string> => {
        runs += 1;
        await tolerate(() => deps.later);
        log.push(label('client run', runs));
        if (runs > 1) {
          await throwGate.promise;
          return assert.fail(boom);
        }
        return {
          [Symbol.asyncDispose]: async () => {
            log.push('release start');
            seen.aborted = signal.aborted;
            seen.reason = signal.reason;
            await disposal.promise;
            log.push('release client 1');
          },
        };
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('client run 2');
    throwGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('release start');
    expect(seen).toStrictEqual({ aborted: true, reason: boom });
    expect(defectOf(await pending)).toBe(boom);
    const disposing = watch(Promise.resolve(app[Symbol.asyncDispose]()));
    await flushAll(FLUSHES);
    expect(disposing.isDone()).toBe(false);
    disposal.resolve();
    await flushAll(FLUSHES);
    expect(disposing.isDone()).toBe(true);
    expect(count(log, 'release client 1')).toBe(1);
  });

  it('[PA-17] [regression] the build is closed with the cycle error before a dropped value is released', async () => {
    const log: string[] = [];
    const gateB = gate();
    const disposal = gate();
    const seen: { aborted?: boolean; reason?: unknown } = {};
    let runs = 0;
    const app = wire({
      a: async (
        deps: { readonly b: string },
        { signal }: FactoryContext,
      ): Promise<AsyncDisposable | string> => {
        runs += 1;
        await tolerate(() => deps.b);
        log.push(label('a run', runs));
        if (runs > 1) return 'a';
        return {
          [Symbol.asyncDispose]: async () => {
            log.push('release start');
            seen.aborted = signal.aborted;
            seen.reason = signal.reason;
            await disposal.promise;
            log.push('release a 1');
          },
        };
      },
      b: async ({ a: _a }: { readonly a: unknown }) => {
        await gateB.promise;
        return 'b';
      },
    });
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    gateB.resolve();
    await flushAll(FLUSHES);
    const failure = defectOf(await pending);
    expect(String(failure)).toContain('wire: cycle');
    expect(log).toContain('release start');
    expect(seen.aborted).toBe(true);
    expect(seen.reason).toBe(failure);
    disposal.resolve();
    await app[Symbol.asyncDispose]();
    expect(count(log, 'release a 1')).toBe(1);
  });

  it('[PA-17] [regression] a provisional value created before the own park of the entry finds a cycle is released once', async () => {
    const log: string[] = [];
    const disposal = gate();
    const aReturns = gate();
    const seen: { aborted?: boolean; reason?: unknown } = {};
    const app = wire({
      a: async (
        deps: { readonly b: string },
        { signal }: FactoryContext,
      ): Promise<AsyncDisposable> => {
        await tolerate(() => deps.b);
        await aReturns.promise;
        return {
          [Symbol.asyncDispose]: async () => {
            log.push('release start');
            seen.aborted = signal.aborted;
            seen.reason = signal.reason;
            await disposal.promise;
            log.push('release a 1');
          },
        };
      },
      b: ({ a: _a }: { readonly a: unknown }) => 'b',
    });
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    aReturns.resolve();
    await flushAll(FLUSHES);
    const failure = defectOf(await pending);
    expect(String(failure)).toContain('wire: cycle');
    expect(log).toContain('release start');
    expect(seen.reason).toBe(failure);
    disposal.resolve();
    await app[Symbol.asyncDispose]();
    expect(count(log, 'release a 1')).toBe(1);
  });

  it('[PA-18] [regression] a dropped value that another entry returns after the closure is released once in total', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const lateReturn = gate();
    const boom = new Error('boom');
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: async (deps: { readonly later: string }) => {
        runs += 1;
        await tolerate(() => deps.later);
        return runs === 1 ? shared : 'a';
      },
      b: async () => {
        await lateReturn.promise;
        return shared;
      },
      boom: async (): Promise<string> => {
        await flushAll();
        return assert.fail(boom);
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    expect(defectOf(await pending)).toBe(boom);
    lateReturn.resolve();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(count(log, 'release shared')).toBe(1);
  });
});
