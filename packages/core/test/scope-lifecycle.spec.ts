import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { settle } from '../../kernel/src/outcome.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Result } from '../../kernel/src/result.ts';
import type { Op, Scope } from '../../kernel/src/types.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import { settledPlain } from '../../kernel/test/support/ops.ts';
import { watcher, sleeper, started } from './support/scope.ts';
import type { NoDeps } from './support/scope.ts';

describe('core/scope', () => {
  it("[DL-28] onExit 'join' waits for every child and does not abort them", async () => {
    const gate = deferred<undefined>();
    let abortedAfter: boolean | undefined;
    const child = op('child')(async (ctx) => {
      await gate.promise;
      abortedAfter = ctx.signal.aborted;
      return 'child';
    });
    const target = scope(
      async (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target);
    expect(state.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(abortedAfter).toBe(false);
  });

  it("[DL-28] onExit 'abort' aborts children when the body returns and waits for their cleanup", async () => {
    const log: string[] = [];
    const cleanup = deferred<undefined>();
    const target = scope(
      async (s) => {
        s.spawn(watcher('w', log, cleanup.promise));
        return Promise.resolve(1);
      },
      { onExit: 'abort' },
    );
    const { pending, watcher: state } = await started(target);
    expect(log).toStrictEqual(['w:aborted']);
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['w:aborted', 'w:cleanup end']);
  });

  type Build = (body: (s: Scope<never, NoDeps>) => Promise<number>) => Op<number>;
  const defaultForms: ReadonlyArray<readonly [string, Build]> = [
    ['scope(body)', (body) => scope(body)],
    ['scope(body, {})', (body) => scope(body, {})],
    ['scope(body, { abandonAfter: 1000 })', (body) => scope(body, { abandonAfter: 1000 })],
  ];
  for (const [form, build] of defaultForms) {
    it(`[DL-28] without onExit the default is abort (${form})`, async () => {
      const log: string[] = [];
      const target = build(async (s) => {
        s.spawn(watcher('w', log));
        return Promise.resolve(1);
      });
      expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
      expect(log).toStrictEqual(['w:aborted']);
    });
  }

  it("[DL-28] a scope with no children ends at once with the body's value", async () => {
    const clock = manualClock();
    const target = scope(async () => Promise.resolve('done'), { onExit: 'join' });
    expect(await settledPlain(target, { clock })).toStrictEqual({
      kind: 'ok',
      value: 'done',
    });
    expect(clock.pending()).toBe(0);
  });

  it('[DL-28] four children sleeping 1000 ms are joined when the body returns', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      async (s) => {
        for (let i = 0; i < 4; i += 1) {
          s.spawn(sleeper(`sleeper${String(i)}`, 1000, log, 'done'));
        }
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(500);
    expect(state.isDone()).toBe(false);
    expect(log).toStrictEqual([]);
    await clock.advance(500);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['done', 'done', 'done', 'done']);
  });

  it('[DL-28] an inner scope is not delayed by a child of an outer scope', async () => {
    const log: string[] = [];
    let innerResult: Result<number, never> | undefined;
    let sizeAtInner: number | undefined;
    const outer = scope(
      async (s) => {
        s.spawn(watcher('outer-child', log));
        innerResult = await run(scope(async () => Promise.resolve(1), { onExit: 'join' }));
        sizeAtInner = s.size;
        return 'outer';
      },
      { onExit: 'abort' },
    );
    expect(await settledPlain(outer)).toStrictEqual({ kind: 'ok', value: 'outer' });
    expect(innerResult).toStrictEqual({ kind: 'ok', value: 1 });
    expect(sizeAtInner).toBe(1);
  });

  it('[DL-28] a resource declared inside the body is disposed when the body returns, before children are ended', async () => {
    const log: string[] = [];
    const clock = manualClock();
    const target = scope(
      async (s) => {
        await using guard = {
          label: 'resource',
          [Symbol.asyncDispose]: async (): Promise<void> => {
            log.push('resource disposed');
            return Promise.resolve();
          },
        };
        s.spawn(sleeper('late', 100, log, 'child done'));
        expect(guard.label).toBe('resource');
        return 1;
      },
      { onExit: 'join' },
    );
    const { pending } = await started(target, { clock });
    await clock.advance(100);
    await pending;
    expect(log).toStrictEqual(['resource disposed', 'child done']);
  });

  it('[DL-28] a resource acquired outside the scope is disposed after every child has ended', async () => {
    const log: string[] = [];
    const host = op('host')(async (ctx) => {
      await using guard = {
        label: 'resource',
        [Symbol.asyncDispose]: async (): Promise<void> => {
          log.push('resource disposed');
          return Promise.resolve();
        },
      };
      const value = await ctx.use(
        scope(
          async (s) => {
            s.spawn(watcher('child', log));
            return Promise.resolve(1);
          },
          { onExit: 'abort' },
        ),
      );
      expect(guard.label).toBe('resource');
      return value;
    });
    expect(await settledPlain(host)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['child:aborted', 'resource disposed']);
  });

  it("[DL-28] deps and clock of the scope's run reach every child", async () => {
    const clock = manualClock(500);
    const child = op<{ deps: { tag: string } }>('reader')(async (ctx) =>
      Promise.resolve([ctx.deps.tag, ctx.now()] as const),
    );
    const target = scope<Result<readonly [string, number], never>, never, { tag: string }>(
      async (s) => s.spawn(child).done,
    );
    const outcome = await run(settle(target), { tag: 'T' }, { clock });
    expect(outcome).toStrictEqual({
      kind: 'ok',
      value: { kind: 'ok', value: { kind: 'ok', value: ['T', 500] } },
    });
  });
});
