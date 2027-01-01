import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { flushAll, gate } from './support/async.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire, failingRelease } from './support/resources.ts';
import type { Res } from './support/resources.ts';
import { FLUSHES, count, label, marking, releasable, tolerate } from './support/provisional-log.ts';

describe('wire/provisional-release', () => {
  it('[PA-01] [regression] a dropped provisional value is released once at the end of the build, before the outcome', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly config: string }) => {
        runs += 1;
        await tolerate(() => deps.config);
        return acquire(log, label('client', runs));
      },
      config: async () => {
        await configGate.promise;
        log.push('config built');
        return 'cfg';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    configGate.resolve();
    const outcome = await pending;
    expect(log).toStrictEqual([
      'acquire client 1',
      'config built',
      'acquire client 2',
      'release client 1',
      'outcome',
    ]);
    expect(assertOk(outcome).client.name).toBe('client 2');
    await app[Symbol.asyncDispose]();
    expect(log.slice(5)).toStrictEqual(['release client 2']);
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
    const pending = marking(log, run(app));
    await flushAll(FLUSHES);
    expect(count(log, 'acquire client 2')).toBe(1);
    secondGate.resolve();
    const outcome = await pending;
    expect(log).toStrictEqual([
      'acquire client 1',
      'acquire client 2',
      'acquire client 3',
      'release client 1',
      'release client 2',
      'outcome',
    ]);
    expect(assertOk(outcome).client.name).toBe('client 3');
    await app[Symbol.asyncDispose]();
    expect(log.slice(6)).toStrictEqual(['release client 3']);
  });

  it('[PA-03] [regression] a dropped value with only a synchronous disposal is released too, once', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly config: string }) => {
        runs += 1;
        await tolerate(() => deps.config);
        return runs === 1 ? releasable(log, 'sync 1') : 'client';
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
    expect(log).toStrictEqual(['acquire sync 1', 'release sync 1', 'outcome']);
  });

  it('[PA-04] [regression] a provisional attempt that rejects disposes nothing and runs again', async () => {
    const log: string[] = [];
    const configGate = gate();
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly config: string }) => {
        runs += 1;
        await tolerate(() => deps.config);
        if (runs === 1) return assert.fail(new Error('provisional'));
        return acquire(log, label('client', runs));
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
    expect(log).toStrictEqual(['acquire client 2', 'outcome']);
  });

  it('[PA-05] [regression] a provisional attempt that returns a value that is not disposable disposes nothing and throws nothing', async () => {
    const log: string[] = [];
    const configGate = gate();
    const returned: unknown[] = [{ plain: true }, 7, undefined];
    let runs = 0;
    const app = wire({
      client: async (deps: { readonly config: string }) => {
        runs += 1;
        await tolerate(() => deps.config);
        return returned[runs - 1] ?? acquire(log, 'client');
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
    await flushAll();
    expect(log).toStrictEqual(['outcome']);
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
    const pending = marking(log, run(app));
    await flushAll();
    configGate.resolve();
    const outcome = assertOk(await pending);
    expect(outcome.earlier.live).toBe(true);
    expect(log).toStrictEqual(['acquire earlier', 'acquire client', 'outcome']);
    await app[Symbol.asyncDispose]();
    expect(log.slice(3)).toStrictEqual(['release client', 'release earlier']);
  });

  it('[PA-07] [regression] a dropped value whose disposal throws ends the build as a defect, and the built entries are disposed in reverse order', async () => {
    const log: string[] = [];
    const configGate = gate();
    const boom = new Error('dispose failed');
    let runs = 0;
    const app = wire({
      earlier: () => acquire(log, 'earlier'),
      client: async (deps: { readonly config: string }) => {
        runs += 1;
        await tolerate(() => deps.config);
        return runs === 1 ? failingRelease(log, 'client 1', boom) : acquire(log, 'client 2');
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    configGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    expect(log).toStrictEqual([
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
      client: async (deps: { readonly config: string }) => {
        await tolerate(() => deps.config);
        return failingRelease(log, 'client 1', new Error('dispose failed'));
      },
      config: async () => {
        await configGate.promise;
        return 'cfg';
      },
      boom: async (): Promise<string> => {
        await boomGate.promise;
        return assert.fail(boom);
      },
    });
    const pending = marking(log, run(app));
    await flushAll();
    boomGate.resolve();
    expect(defectOf(await pending)).toBe(boom);
    configGate.resolve();
    await flushAll(FLUSHES);
    expect(count(log, 'release client 1')).toBe(1);
  });
});
