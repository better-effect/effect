/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { DISPOSED_MESSAGE } from '../src/wire.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flushAll, gate } from './support/async.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';

describe('wire/build', () => {
  it('[R3-B-05] a failed build is not cached; the next run builds again', async () => {
    const log: string[] = [];
    let attempts = 0;
    let lastB: { live: boolean } | undefined;
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }) => {
        attempts += 1;
        if (attempts === 1) return panic(new Error('transient'));
        const made = acquire(log, 'b');
        lastB = made;
        return made;
      },
    });
    const first = await run(app);
    expect(defectOf(first)).toStrictEqual(new Error('transient'));
    expect(log).toStrictEqual(['acquire a', 'release a']);
    log.length = 0;
    assertOk(await run(app));
    expect(log).toStrictEqual(['acquire a', 'acquire b']);
    await app[Symbol.asyncDispose]();
    expect(lastB?.live).toBe(false);
  });

  it('[B-wire-misc02-03] a late or failed build never leaks acquired entries', async () => {
    const log: string[] = [];
    const slowGate = gate();
    const controller = abortController();
    const app = wire({
      fast: () => acquire(log, 'fast'),
      slow: async () => {
        await slowGate.promise;
        return acquire(log, 'slow');
      },
    });
    const pending = early(run(app, {}, { signal: controller.signal }));
    await flushAll();
    const reason = new Error('stop');
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    slowGate.resolve();
    await flushAll();
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line === 'release fast')).toHaveLength(1);
    expect(log.filter((line) => line === 'release slow')).toHaveLength(1);

    const failedLog: string[] = [];
    const failing = wire({
      one: () => acquire(failedLog, 'one'),
      two: (_deps: { readonly one: unknown }) => acquire(failedLog, 'two'),
      three: (_deps: { readonly two: unknown }): string => {
        return panic(new Error('late failure'));
      },
    });
    const outcome = await run(failing);
    expect(outcome.kind).toBe('defect');
    expect(failedLog).toStrictEqual(['acquire one', 'acquire two', 'release two', 'release one']);
  });

  it('[B-RcRef-coreconc03-05] partial build then failure', async () => {
    const log: string[] = [];
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }): string => {
        return panic(new Error('boom'));
      },
    });
    const outcome = await run(app);
    expect(defectOf(outcome)).toStrictEqual(new Error('boom'));
    expect(log.filter((line) => line === 'release a')).toHaveLength(1);
    await app[Symbol.asyncDispose]();
    expect(log.filter((line) => line === 'release a')).toHaveLength(1);
    const again = await run(app);
    expect(reasonOf(again)).toHaveProperty('message', DISPOSED_MESSAGE);
    expect(log.filter((line) => line === 'acquire a')).toHaveLength(1);
  });

  it('[B-RcRef-coreconc03-06] runs during a pending build share it', async () => {
    const log: string[] = [];
    const buildGate = gate();
    let factoryRuns = 0;
    const app = wire({
      r: async () => {
        factoryRuns += 1;
        await buildGate.promise;
        return acquire(log, 'r');
      },
    });
    const one = early(run(app));
    const two = early(run(app));
    await flushAll();
    buildGate.resolve();
    const first = assertOk(await one);
    const second = assertOk(await two);
    expect(first).toBe(second);
    expect(factoryRuns).toBe(1);
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual(['acquire r', 'release r']);
  });

  it('[B-LayerRef-coreconc02-02] concurrent first runs share one build and a caller abort cancels only its own wait', async () => {
    const buildGate = gate();
    let factoryRuns = 0;
    const app = wire({
      r: async () => {
        factoryRuns += 1;
        await buildGate.promise;
        return { n: 1 };
      },
    });
    const controller = abortController();
    const reason = new Error('caller 1 left');
    const one = early(run(app, {}, { signal: controller.signal }));
    const two = early(run(app));
    await flushAll();
    controller.abort(reason);
    expect(reasonOf(await one)).toBe(reason);
    buildGate.resolve();
    const second = assertOk(await two);
    const third = assertOk(await run(app));
    expect(third).toBe(second);
    expect(factoryRuns).toBe(1);
  });

  it('[new] a run with an already aborted signal starts nothing', async () => {
    let factoryRuns = 0;
    const app = wire({
      r: () => {
        factoryRuns += 1;
        return 1;
      },
    });
    const reason = new Error('R');
    const outcome = await run(app, {}, { signal: AbortSignal.abort(reason) });
    expect(reasonOf(outcome)).toBe(reason);
    expect(factoryRuns).toBe(0);
  });
});
