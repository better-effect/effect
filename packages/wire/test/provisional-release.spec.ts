/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { abortController } from './support/abort.ts';
import { early, flushAll, gate, watch } from './support/async.ts';
import type { Gate } from './support/async.ts';
import { defectOf, reasonOf, valueOf } from './support/outcomes.ts';
import { acquire, failingRelease } from './support/resources.ts';
import type { Res } from './support/resources.ts';

const FLUSHES = 8;

function label(prefix: string, count: number): string {
  return `${prefix} ${String(count)}`;
}

async function marking<T>(log: string[], pending: Promise<T>): Promise<T> {
  const outcome = await early(pending);
  log.push('outcome');
  return outcome;
}

function releasable(log: string[], name: string): Disposable {
  log.push(`acquire ${name}`);
  return {
    [Symbol.dispose]: () => {
      log.push(`release ${name}`);
    },
  };
}

function gated(log: string[], name: string, wait: Gate): Res {
  log.push(`acquire ${name}`);
  const value: Res = {
    name,
    live: true,
    [Symbol.asyncDispose]: async () => {
      log.push(`release start ${name}`);
      await wait.promise;
      value.live = false;
      log.push(`release ${name}`);
    },
  };
  return value;
}

async function tolerate(read: () => unknown): Promise<void> {
  await Promise.allSettled([Promise.resolve().then(read)]);
}

function count(log: readonly string[], entry: string): number {
  return log.filter((line) => line === entry).length;
}

describe('wire/provisional-release', () => {
  it('[PA-01] a dropped provisional value is released once at the end of the build, before the outcome', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      client: ({ config: _config }: { readonly config: string }) => {
        runs += 1;
        return acquire(log, label('client', runs));
      },
      config: async () => {
        await configGate.promise;
        log.push('config built');
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    const outcome = await pending;
    expect(log).toEqual([
      'acquire client 1',
      'config built',
      'acquire client 2',
      'release client 1',
      'outcome',
    ]);
    expect(valueOf(outcome).client.name).toBe('client 2');
    await app[Symbol.asyncDispose]();
    expect(log.slice(5)).toEqual(['release client 2']);
  });

  it('[PA-02] two dropped attempts are released once each, in the order of the drops, before the outcome', async () => {
    const log: string[] = [];
    const secondGate = gate();
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly first: string; readonly second: string }) => {
        runs += 1;
        const name = label('client', runs);
        await tolerate(() => deps.first);
        await tolerate(() => deps.second);
        return acquire(log, name);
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
    const pending = marking(log, run(app.deps));
    await flushAll(FLUSHES);
    expect(count(log, 'acquire client 2')).toBe(1);
    secondGate.resolve();
    const outcome = await pending;
    expect(log).toEqual([
      'acquire client 1',
      'acquire client 2',
      'acquire client 3',
      'release client 1',
      'release client 2',
      'outcome',
    ]);
    expect(valueOf(outcome).client.name).toBe('client 3');
    await app[Symbol.asyncDispose]();
    expect(log.slice(6)).toEqual(['release client 3']);
  });

  it('[PA-03] a dropped value with only a synchronous disposal is released too, once', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      client: ({ config: _config }: { readonly config: string }) => {
        runs += 1;
        return runs === 1 ? releasable(log, 'sync 1') : 'client';
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    valueOf(await pending);
    expect(log).toEqual(['acquire sync 1', 'release sync 1', 'outcome']);
  });

  it('[PA-04] [regression] a provisional attempt that rejects disposes nothing and runs again', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      client: ({ config: _config }: { readonly config: string }) => {
        runs += 1;
        if (runs === 1) return assert.fail(new Error('provisional'));
        return acquire(log, label('client', runs));
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    valueOf(await pending);
    expect(runs).toBe(2);
    expect(log).toEqual(['acquire client 2', 'outcome']);
  });

  it('[PA-05] [regression] a provisional attempt that returns a value that is not disposable disposes nothing and throws nothing', async () => {
    const log: string[] = [];
    const configGate = gate();
    const returned: unknown[] = [{ plain: true }, 7, undefined];
    let runs = 0;
    const app = wire({
      client: ({ config: _config }: { readonly config: string }) => {
        runs += 1;
        return returned[runs - 1] ?? acquire(log, 'client');
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    valueOf(await pending);
    await flushAll();
    expect(log).toEqual(['outcome']);
  });

  it('[PA-06] [regression] a held value that a provisional attempt returns is released once, at the disposal of the wiring', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      earlier: () => acquire(log, 'earlier'),
      client: async (deps: { readonly config: string; readonly earlier: Res }) => {
        runs += 1;
        await flushAll(2);
        const held = deps.earlier;
        await tolerate(() => deps.config);
        return runs === 1 ? held : acquire(log, 'client');
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    const outcome = valueOf(await pending);
    expect(outcome.earlier.live).toBe(true);
    expect(log).toEqual(['acquire earlier', 'acquire client', 'outcome']);
    await app[Symbol.asyncDispose]();
    expect(log.slice(3)).toEqual(['release client', 'release earlier']);
  });

  it('[PA-07] a dropped value whose disposal throws ends the build as a defect, and the built entries are disposed in reverse order', async () => {
    const log: string[] = [];
    const configGate = gate();
    const boom = new Error('dispose failed');
    let runs = 0;
    const app = wire({
      earlier: () => acquire(log, 'earlier'),
      client: ({ config: _config }: { readonly config: string }) => {
        runs += 1;
        return runs === 1 ? failingRelease(log, 'client 1', boom) : acquire(log, 'client 2');
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    expect(log).toEqual([
      'acquire earlier',
      'acquire client 1',
      'acquire client 2',
      'release client 1',
      'release client 2',
      'release earlier',
      'outcome',
    ]);
  });

  it('[PA-08] [regression] a provisional value is disposed once when the build closes while it waits, and a throwing disposal keeps the sibling outcome', async () => {
    const log: string[] = [];
    const configGate = gate();
    const boomGate = gate();
    const boom = new Error('boom');
    const app = wire({
      client: ({ config: _config }: { readonly config: string }) =>
        failingRelease(log, 'client 1', new Error('dispose failed')),
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
      boom: async (): Promise<string> => {
        await boomGate.promise;
        return assert.fail(boom);
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    boomGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    configGate.resolve();
    await flushAll(FLUSHES);
    expect(count(log, 'release client 1')).toBe(1);
  });

  it('[PA-10] [regression] the same disposable returned again is kept and released once, at the disposal of the wiring', async () => {
    const log: string[] = [];
    const configGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      client: ({ config: _config }: { readonly config: string }) => {
        runs += 1;
        return shared;
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    valueOf(await pending);
    expect(runs).toBe(2);
    expect(shared.live).toBe(true);
    expect(log).toEqual(['acquire shared', 'outcome']);
    await app[Symbol.asyncDispose]();
    expect(log.slice(2)).toEqual(['release shared']);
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
    const pending = marking(log, run(app.deps));
    await flushAll(FLUSHES);
    secondGate.resolve();
    valueOf(await pending);
    expect(runs).toBe(3);
    expect(log).toEqual(['acquire shared', 'outcome']);
    await app[Symbol.asyncDispose]();
    expect(log.slice(2)).toEqual(['release shared']);
  });

  it('[PA-11] [regression] a sibling closes the build while a provisional attempt runs, and its throwing disposal keeps the sibling outcome', async () => {
    const log: string[] = [];
    const lateGate = gate();
    const configGate = gate();
    const boom = new Error('boom');
    const app = wire({
      earlier: () => acquire(log, 'earlier'),
      client: async ({ config: _config }: { readonly config: string }) => {
        await lateGate.promise;
        return failingRelease(log, 'client 1', new Error('dispose failed'));
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
      boom: (): string => assert.fail(boom),
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    expect(defectOf(await pending)).toBe(boom);
    lateGate.resolve();
    await flushAll(FLUSHES);
    configGate.resolve();
    await flushAll(FLUSHES);
    expect(log.filter((line) => line === 'release client 1')).toHaveLength(1);
    expect(log.indexOf('release earlier')).toBeGreaterThan(-1);
  });

  it('[PA-12] the build closes while a dropped value is being released, and every dropped value is released once', async () => {
    const log: string[] = [];
    const firstGate = gate();
    const secondGate = gate();
    const firstDisposal = gate();
    const reason = new Error('outer abort');
    const controller = abortController();
    let runs = 0;
    const app = wire(
      {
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
      },
      { signal: controller.signal },
    );
    const pending = marking(log, run(app.deps));
    await flushAll(FLUSHES);
    firstGate.resolve();
    await flushAll(FLUSHES);
    secondGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('release start client 1');
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    firstDisposal.resolve();
    await flushAll(FLUSHES);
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
      client: ({ config: _config }: { readonly config: Res }) => {
        runs += 1;
        return runs === 1 ? shared : acquire(log, 'client');
      },
      config: async () => {
        await configGate.promise;
        return shared;
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    const outcome = valueOf(await pending);
    expect(outcome.config).toBe(shared);
    expect(outcome.client.name).toBe('client');
    expect(count(log, 'release shared')).toBe(0);
    await app[Symbol.asyncDispose]();
    expect(count(log, 'release shared')).toBe(1);
    expect(count(log, 'release client')).toBe(1);
  });

  it('[PA-13] a dropped value that became another key is released once when a sibling closes the build', async () => {
    const log: string[] = [];
    const configGate = gate();
    const boomGate = gate();
    const boom = new Error('boom');
    const shared = acquire(log, 'shared');
    const app = wire({
      client: ({ config: _config }: { readonly config: Res }) => shared,
      config: async () => {
        await configGate.promise;
        return shared;
      },
      boom: async (): Promise<string> => {
        await boomGate.promise;
        return assert.fail(boom);
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    configGate.resolve();
    await flushAll(FLUSHES);
    boomGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    await flushAll(FLUSHES);
    expect(count(log, 'release shared')).toBe(1);
  });

  it('[PA-14] one object dropped by two entries is released once, at the end of the build', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const shared = acquire(log, 'shared');
    let aRuns = 0;
    let bRuns = 0;
    const app = wire({
      a: ({ later: _later }: { readonly later: string }) => {
        aRuns += 1;
        return aRuns === 1 ? shared : 'a';
      },
      b: ({ later: _later }: { readonly later: string }) => {
        bRuns += 1;
        return bRuns === 1 ? shared : 'b';
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll();
    laterGate.resolve();
    valueOf(await pending);
    expect(log).toEqual(['acquire shared', 'release shared', 'outcome']);
  });

  it('[PA-15] [regression] a value that one entry retains after another entry dropped it is not released while the build runs', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const retainGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: ({ later: _later }: { readonly later: string }) => {
        runs += 1;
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
    const pending = marking(log, run(app.deps));
    await flushAll();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('a run 2');
    retainGate.resolve();
    const outcome = valueOf(await pending);
    expect(outcome.b).toBe(shared);
    expect(shared.live).toBe(true);
    expect(count(log, 'release shared')).toBe(0);
    await app[Symbol.asyncDispose]();
    expect(count(log, 'release shared')).toBe(1);
  });

  it('[PA-15] two final keys that return a dropped value keep one registration at the position of the first', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const firstGate = gate();
    const middleGate = gate();
    const lastGate = gate();
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: ({ later: _later }: { readonly later: string }) => {
        runs += 1;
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
    const pending = marking(log, run(app.deps));
    await flushAll();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('a run 2');
    firstGate.resolve();
    await flushAll(FLUSHES);
    middleGate.resolve();
    await flushAll(FLUSHES);
    lastGate.resolve();
    const outcome = valueOf(await pending);
    expect(outcome.b).toBe(shared);
    expect(outcome.c).toBe(shared);
    expect(shared.live).toBe(true);
    expect(count(log, 'release shared')).toBe(0);
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line.startsWith('release '))).toEqual([
      'release middle',
      'release shared',
    ]);
  });

  it('[PA-16] a value dropped, then stored under another key, then closed over is released once in total', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const boomGate = gate();
    const boom = new Error('boom');
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: ({ later: _later }: { readonly later: string }) => {
        runs += 1;
        return runs === 1 ? shared : 'a';
      },
      third: () => shared,
      boom: async (): Promise<string> => {
        await boomGate.promise;
        return assert.fail(boom);
      },
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll(FLUSHES);
    boomGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(count(log, 'release shared')).toBe(1);
  });

  it('[PA-17] the build is closed with the reason of a final throw before a dropped value is released', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const throwGate = gate();
    const disposal = gate();
    const boom = new Error('boom');
    const seen: { aborted?: boolean; reason?: unknown } = {};
    let runs = 0;
    const app = wire({
      client: async (
        { later: _later }: { readonly later: string },
        { signal }: FactoryContext,
      ): Promise<Disposable | string> => {
        runs += 1;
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
    const pending = marking(log, run(app.deps));
    await flushAll();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('client run 2');
    throwGate.resolve();
    await flushAll(FLUSHES);
    expect(log).toContain('release start');
    expect(seen).toEqual({ aborted: true, reason: boom });
    expect(defectOf(await pending)).toBe(boom);
    const disposing = watch(app[Symbol.asyncDispose]());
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
      a: ({ b: _b }: { readonly b: string }, { signal }: FactoryContext): Disposable | string => {
        runs += 1;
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
    const pending = marking(log, run(app.deps));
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

  it('[PA-17] a provisional value created before the own park of the entry finds a cycle is released once', async () => {
    const log: string[] = [];
    const disposal = gate();
    const aReturns = gate();
    const seen: { aborted?: boolean; reason?: unknown } = {};
    const app = wire({
      a: async (
        { b: _b }: { readonly b: string },
        { signal }: FactoryContext,
      ): Promise<Disposable> => {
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
    const pending = marking(log, run(app.deps));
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

  it('[PA-18] a dropped value that another entry returns after the closure is released once in total', async () => {
    const log: string[] = [];
    const laterGate = gate();
    const lateReturn = gate();
    const boom = new Error('boom');
    const shared = acquire(log, 'shared');
    let runs = 0;
    const app = wire({
      a: ({ later: _later }: { readonly later: string }) => {
        runs += 1;
        return runs === 1 ? shared : 'a';
      },
      b: async () => {
        await lateReturn.promise;
        return shared;
      },
      boom: (): string => assert.fail(boom),
      later: async () => {
        await laterGate.promise;
        return 'later';
      },
    });
    const pending = marking(log, run(app.deps));
    await flushAll(FLUSHES);
    expect(defectOf(await pending)).toBe(boom);
    lateReturn.resolve();
    laterGate.resolve();
    await flushAll(FLUSHES);
    expect(count(log, 'release shared')).toBe(1);
  });
});
