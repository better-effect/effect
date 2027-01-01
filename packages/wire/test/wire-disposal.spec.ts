/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { ok, panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { early, flushAll, gate, untilAborted } from './support/async.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { onAbort } from '../../kernel/test/support/ops.ts';
import { acquire, chainOf, failingRelease } from './support/resources.ts';

describe('wire/build', () => {
  it('[B-Layer-coreconc02-05] disposal in reverse build order, skipping plain values', async () => {
    const log: string[] = [];
    const app = wire({
      s1: () => acquire(log, '1'),
      s2: (_deps: { readonly s1: unknown }) => acquire(log, '2'),
      s3: (_deps: { readonly s2: unknown }) => acquire(log, '3'),
      plain: () => 7,
    });
    assertOk(await run(app));
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual([
      'acquire 1',
      'acquire 2',
      'acquire 3',
      'release 3',
      'release 2',
      'release 1',
    ]);

    const syncLog: string[] = [];
    const second = wire({
      plain: () => 7,
      sync: () => ({
        [Symbol.dispose]: () => {
          syncLog.push('sync released');
        },
      }),
    });
    assertOk(await run(second));
    await second[Symbol.asyncDispose]();
    expect(syncLog).toStrictEqual(['sync released']);
  });

  it('[B-ManagedRuntime-coreconc02-02] scoped block ownership', async () => {
    let disposed = 0;
    {
      await using app = wire({
        log: () => ({
          [Symbol.asyncDispose]: async () => {
            disposed += 1;
            await Promise.resolve();
          },
        }),
      });
      assertOk(await run(app));
      expect(disposed).toBe(0);
    }
    expect(disposed).toBe(1);
  });

  it('[new] disposing a handle that never built, and disposing twice', async () => {
    let factoryRuns = 0;
    let disposals = 0;
    const map = {
      r: () => {
        factoryRuns += 1;
        return {
          [Symbol.asyncDispose]: async () => {
            disposals += 1;
            await Promise.resolve();
          },
        };
      },
    };
    const idle = wire(map);
    await idle[Symbol.asyncDispose]();
    await idle[Symbol.asyncDispose]();
    expect(factoryRuns).toBe(0);
    expect(disposals).toBe(0);
    const built = wire(map);
    assertOk(await run(built));
    await built[Symbol.asyncDispose]();
    await built[Symbol.asyncDispose]();
    expect(disposals).toBe(1);
  });

  it('[B-Layer-coreconc02-06] a build that fails after an earlier success disposes that success in reverse order', async () => {
    const log: string[] = [];
    const failure = new Error('failed!');
    const app = wire({
      s1: () => acquire(log, '1'),
      s2: (_deps: { readonly s1: unknown }) => acquire(log, '2'),
      s3: (_deps: { readonly s2: unknown }): string => {
        return panic(failure);
      },
    });
    const outcome = await run(app);
    expect(defectOf(outcome)).toBe(failure);
    expect(log).toStrictEqual(['acquire 1', 'acquire 2', 'release 2', 'release 1']);
  });

  it('[B-Layer-coreconc02-07] cleanup errors are kept SuppressedError-style', async () => {
    const log: string[] = [];
    const app = wire({
      s1: () => failingRelease(log, '1', 'cleanup bad'),
      s2: (_deps: { readonly s1: unknown }): string => {
        return panic('build bad');
      },
    });
    const defect = defectOf(await run(app));
    expect(defect).toBeInstanceOf(SuppressedError);
    if (defect instanceof SuppressedError) {
      expect(defect.error).toBe('cleanup bad');
      expect(defect.suppressed).toBe('build bad');
    }

    const order: string[] = [];
    const chained = wire({
      s1: () => failingRelease(order, 'd1', 'd1'),
      s2: (_deps: { readonly s1: unknown }) => failingRelease(order, 'd2', 'd2'),
      s3: (_deps: { readonly s2: unknown }) => failingRelease(order, 'd3', 'd3'),
    });
    assertOk(await run(chained));
    order.length = 0;
    const disposing = run(async () => {
      await chained[Symbol.asyncDispose]();
      return ok(undefined);
    });
    const rejection = defectOf(await disposing);
    expect(order).toStrictEqual(['release d3', 'release d2', 'release d1']);
    expect(rejection).toBeInstanceOf(SuppressedError);
    expect(chainOf(rejection).map(String).toSorted()).toStrictEqual(['d1', 'd2', 'd3']);
  });

  it('[B-Layer-coreconc02-09] launch pattern', async () => {
    const log: string[] = [];
    async function main(signal: AbortSignal): Promise<void> {
      await using app = wire({ s1: () => acquire(log, '1') });
      assertOk(await run(app, {}, { signal }));
      await untilAborted(signal);
    }
    const controller = abortController();
    const running = early(main(controller.signal));
    await flushAll();
    expect(log).toStrictEqual(['acquire 1']);
    controller.abort(new Error('shutdown'));
    await expect(running).rejects.toThrow('shutdown');
    expect(log).toStrictEqual(['acquire 1', 'release 1']);
  });

  it('[B-ManagedRuntime-coreconc02-05] concurrent disposals wait for the first', async () => {
    const log: string[] = [];
    const release = gate();
    let runs = 0;
    const app = wire({
      r: () => ({
        [Symbol.asyncDispose]: async () => {
          runs += 1;
          await release.promise;
          log.push('resource released');
        },
      }),
    });
    assertOk(await run(app));
    const first = early(Promise.resolve(app[Symbol.asyncDispose]()));
    const disposeAgain = async (): Promise<void> => {
      await app[Symbol.asyncDispose]();
      log.push('second dispose done');
    };
    const second = early(disposeAgain());
    await flushAll();
    expect(log).toStrictEqual([]);
    release.resolve();
    await Promise.all([first, second]);
    expect(runs).toBe(1);
    expect(log).toStrictEqual(['resource released', 'second dispose done']);
  });

  it('[B-ManagedRuntime-coreconc02-06] disposal cannot be cancelled by the caller', async () => {
    const log: string[] = [];
    const slow = gate();
    const app = wire({
      db: () => ({
        [Symbol.asyncDispose]: async () => {
          log.push('close database');
          await Promise.resolve();
        },
      }),
      flush: (_deps: { readonly db: unknown }) => ({
        [Symbol.asyncDispose]: async () => {
          await slow.promise;
          log.push('flush logs');
        },
      }),
    });
    assertOk(await run(app));
    const controller = abortController();
    const disposing = early(Promise.resolve(app[Symbol.asyncDispose]()));
    const caller = early(Promise.race([disposing, untilAborted(controller.signal)]));
    controller.abort(new Error('caller gave up'));
    await expect(caller).rejects.toThrow('caller gave up');
    slow.resolve();
    await disposing;
    expect(log).toStrictEqual(['flush logs', 'close database']);
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual(['flush logs', 'close database']);
  });

  it('[B-wire-misc02-02] test resource released before the deps entries', async () => {
    const log: string[] = [];
    const app = wire({
      x: () => acquire(log, 'x'),
      y: (_deps: { readonly x: unknown }) => acquire(log, 'y'),
    });
    assertOk(await run(app));
    const testResource = acquire(log, 'test');
    await testResource[Symbol.asyncDispose]();
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual([
      'acquire x',
      'acquire y',
      'acquire test',
      'release test',
      'release y',
      'release x',
    ]);
  });

  it('[B-RcRef-coreconc03-03] no use after disposal', async () => {
    let factoryRuns = 0;
    const app = wire({
      r: () => {
        factoryRuns += 1;
        return { n: 1 };
      },
    });
    assertOk(await run(app));
    await app[Symbol.asyncDispose]();
    const outcome = await run(app);
    if (outcome.kind === 'defect') {
      expect(
        String(outcome.defect instanceof Error ? outcome.defect.message : outcome.defect),
      ).toContain('disposed');
    } else {
      expect(outcome.kind).toBe('aborted');
    }
    expect(factoryRuns).toBe(1);
  });

  it('[B-RcRef-coreconc03-04] disposing during the first build', async () => {
    const log: string[] = [];
    const buildGate = gate();
    let sawAbort = false;
    const app = wire({
      r: async (_deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        onAbort(signal, () => {
          sawAbort = true;
        });
        await buildGate.promise;
        return acquire(log, 'late');
      },
    });
    const starting = early(run(app));
    const waiting = early(run(app));
    await flushAll();
    const disposing = early(Promise.resolve(app[Symbol.asyncDispose]()));
    await flushAll();
    expect(sawAbort).toBe(true);
    buildGate.resolve();
    await disposing;
    expect((await starting).kind).toBe('aborted');
    expect((await waiting).kind).toBe('aborted');
    expect(log.filter((line) => line === 'release late')).toHaveLength(1);
  });
});
