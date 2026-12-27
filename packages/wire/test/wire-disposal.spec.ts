import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { onAbort } from '../../kernel/test/support/ops.ts';
import { early, flushAll, gate, untilAborted } from './support/async.ts';
import { defectOf, valueOf } from './support/outcomes.ts';
import { acquire, chainOf, failingRelease } from './support/resources.ts';

describe('wire/build', () => {
  it('[B-Layer-coreconc02-05] disposal in reverse build order, skipping plain values', async () => {
    const log: string[] = [];
    const app = wire({
      s1: () => acquire(log, '1'),
      s2: (deps: { readonly s1: unknown }) => {
        ok(deps.s1 !== undefined);
        return acquire(log, '2');
      },
      s3: (deps: { readonly s2: unknown }) => {
        ok(deps.s2 !== undefined);
        return acquire(log, '3');
      },
      plain: () => 7,
    });
    valueOf(await run(app));
    await app[Symbol.asyncDispose]();
    expect(log).toEqual([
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
    valueOf(await run(second));
    await second[Symbol.asyncDispose]();
    expect(syncLog).toEqual(['sync released']);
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
      valueOf(await run(app));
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
    valueOf(await run(built));
    await built[Symbol.asyncDispose]();
    await built[Symbol.asyncDispose]();
    expect(disposals).toBe(1);
  });

  it('[B-Layer-coreconc02-06] a build that fails after an earlier success disposes that success in reverse order', async () => {
    const log: string[] = [];
    const failure = new Error('failed!');
    const app = wire({
      s1: () => acquire(log, '1'),
      s2: (deps: { readonly s1: unknown }) => {
        ok(deps.s1 !== undefined);
        return acquire(log, '2');
      },
      s3: (deps: { readonly s2: unknown }): string => {
        ok(deps.s2 !== undefined);
        return panic(failure);
      },
    });
    const outcome = await run(app);
    expect(defectOf(outcome)).toBe(failure);
    expect(log).toEqual(['acquire 1', 'acquire 2', 'release 2', 'release 1']);
  });

  it('[B-Layer-coreconc02-07] cleanup errors are kept SuppressedError-style', async () => {
    const log: string[] = [];
    const app = wire({
      s1: () => failingRelease(log, '1', 'cleanup bad'),
      s2: (deps: { readonly s1: unknown }): string => {
        ok(deps.s1 !== undefined);
        return panic('build bad');
      },
    });
    const defect = defectOf(await run(app));
    expect(defect).toBeInstanceOf(SuppressedError);
    ok(defect instanceof SuppressedError);
    expect(defect.error).toBe('cleanup bad');
    expect(defect.suppressed).toBe('build bad');

    const order: string[] = [];
    const chained = wire({
      s1: () => failingRelease(order, 'd1', 'd1'),
      s2: (deps: { readonly s1: unknown }) => {
        ok(deps.s1 !== undefined);
        return failingRelease(order, 'd2', 'd2');
      },
      s3: (deps: { readonly s2: unknown }) => {
        ok(deps.s2 !== undefined);
        return failingRelease(order, 'd3', 'd3');
      },
    });
    valueOf(await run(chained));
    order.length = 0;
    const [disposal] = await Promise.allSettled([chained[Symbol.asyncDispose]()]);
    const rejection: unknown = disposal.status === 'rejected' ? disposal.reason : undefined;
    expect(order).toEqual(['release d3', 'release d2', 'release d1']);
    expect(rejection).toBeInstanceOf(SuppressedError);
    expect(chainOf(rejection).map(String).toSorted()).toEqual(['d1', 'd2', 'd3']);
  });

  it('[B-Layer-coreconc02-09] launch pattern', async () => {
    const log: string[] = [];
    async function main(signal: AbortSignal): Promise<void> {
      await using app = wire({ s1: () => acquire(log, '1') });
      valueOf(await run(app, {}, { signal }));
      await untilAborted(signal);
    }
    const controller = abortController();
    const running = early(main(controller.signal));
    await flushAll();
    expect(log).toEqual(['acquire 1']);
    controller.abort(new Error('shutdown'));
    await expect(running).rejects.toThrow('shutdown');
    expect(log).toEqual(['acquire 1', 'release 1']);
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
    valueOf(await run(app));
    const first = early(Promise.resolve(app[Symbol.asyncDispose]()));
    async function disposeSecond(): Promise<void> {
      await app[Symbol.asyncDispose]();
      log.push('second dispose done');
    }
    const second = early(disposeSecond());
    await flushAll();
    expect(log).toEqual([]);
    release.resolve();
    await Promise.all([first, second]);
    expect(runs).toBe(1);
    expect(log).toEqual(['resource released', 'second dispose done']);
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
      flush: (deps: { readonly db: unknown }) => {
        ok(deps.db !== undefined);
        return {
          [Symbol.asyncDispose]: async () => {
            await slow.promise;
            log.push('flush logs');
          },
        };
      },
    });
    valueOf(await run(app));
    const controller = abortController();
    const disposing = early(Promise.resolve(app[Symbol.asyncDispose]()));
    const caller = early(Promise.race([disposing, untilAborted(controller.signal)]));
    controller.abort(new Error('caller gave up'));
    await expect(caller).rejects.toThrow('caller gave up');
    slow.resolve();
    await disposing;
    expect(log).toEqual(['flush logs', 'close database']);
    await app[Symbol.asyncDispose]();
    expect(log).toEqual(['flush logs', 'close database']);
  });

  it('[B-wire-misc02-02] test resource released before the deps entries', async () => {
    const log: string[] = [];
    const app = wire({
      x: () => acquire(log, 'x'),
      y: (deps: { readonly x: unknown }) => {
        ok(deps.x !== undefined);
        return acquire(log, 'y');
      },
    });
    valueOf(await run(app));
    const testResource = acquire(log, 'test');
    await testResource[Symbol.asyncDispose]();
    await app[Symbol.asyncDispose]();
    expect(log).toEqual([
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
    valueOf(await run(app));
    await app[Symbol.asyncDispose]();
    const outcome = await run(app);
    const refused =
      outcome.kind === 'defect' &&
      String(outcome.defect instanceof Error ? outcome.defect.message : outcome.defect).includes(
        'disposed',
      );
    expect(refused || outcome.kind === 'aborted').toBe(true);
    expect(factoryRuns).toBe(1);
  });

  it('[B-RcRef-coreconc03-04] disposing during the first build', async () => {
    const log: string[] = [];
    const buildGate = gate();
    let sawAbort = false;
    const app = wire({
      r: async (deps: unknown, { signal }: { readonly signal: AbortSignal }) => {
        ok(deps !== undefined);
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
