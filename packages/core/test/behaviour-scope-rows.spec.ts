import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Scope, Task } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  flush,
  flushAll,
  onAbort,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { shield } from '../src/shield.ts';
import { sleeper, started, stubborn, watcher } from '../../kernel/test/support/scope.ts';

describe('core/scope behaviour rows', () => {
  it('[B-Effect-coreconc01-03] an abort right after the scope is entered closes it once and the child still sees the deps', async () => {
    const log: string[] = [];
    const controller = abortController();
    const child = op<{ deps: { tag: string } }>('child')<never>(async (ctx) => {
      log.push(`deps ${ctx.deps.tag}`);
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      log.push('cleanup');
      return throwNow(thrown);
    });
    const target = scope<number, never, { tag: string }>(async (s) => {
      s.spawn(child);
      controller.abort('stop');
      await Promise.resolve();
      return 1;
    });
    const outcome = await run(target, { tag: 'a' }, { signal: controller.signal });
    await flushAll();
    expect(outcome).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(log).toStrictEqual(['deps a', 'cleanup']);
  });

  it('[B-Effect-coreconc01-62] a joining scope settles after every child, an aborting scope aborts the waiting child and awaits its cleanup', async () => {
    const gate = deferred<undefined>();
    const joined = await started(
      scope(
        async (s) => {
          s.spawn(stubborn('c', gate));
          return Promise.resolve(1);
        },
        { onExit: 'join' },
      ),
    );
    expect(joined.watcher.isDone()).toBe(false);
    gate.resolve(undefined);
    expect(await joined.pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(
      await settledPlain(scope(async () => Promise.resolve(2), { onExit: 'join' })),
    ).toStrictEqual({ kind: 'ok', value: 2 });
    for (const options of [{ onExit: 'abort' } as const, undefined]) {
      const log: string[] = [];
      const cleanup = deferred<undefined>();
      const aborting = await started(
        scope(async (s) => {
          s.spawn(watcher('c', log, cleanup.promise));
          return Promise.resolve(1);
        }, options),
      );
      await flushAll();
      expect(aborting.watcher.isDone()).toBe(false);
      cleanup.resolve(undefined);
      expect(await aborting.pending).toStrictEqual({ kind: 'ok', value: 1 });
      expect(log).toStrictEqual(['c:aborted', 'c:cleanup end']);
    }
  });

  it('[B-Effect-coreconc01-63] aborting the caller while the scope waits for its children aborts them and settles aborted', async () => {
    const controller = abortController();
    const log: string[] = [];
    let task: Task<never, never> | undefined;
    const target = scope(
      async (s) => {
        task = s.spawn(watcher('c', log));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const waiting = await started(target, { signal: controller.signal });
    expect(waiting.watcher.isDone()).toBe(false);
    controller.abort('halt');
    expect(await waiting.pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(await task?.done).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(log).toStrictEqual(['c:aborted']);
  });

  it('[B-Effect-coreconc01-66] a scope waits only for the children of its own handle', async () => {
    const log: string[] = [];
    const outerChild = deferred<undefined>();
    const target = op('both')(async (ctx) =>
      ctx.use(
        scope(
          async (outer) => {
            outer.spawn(
              op('outer child')(async () => {
                await outerChild.promise;
                log.push('outer child ended');
              }),
            );
            const inner = await ctx.use(scope(async () => Promise.resolve(1), { onExit: 'join' }));
            log.push('inner settled');
            outerChild.resolve(undefined);
            return inner;
          },
          { onExit: 'join' },
        ),
      ),
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['inner settled', 'outer child ended']);
  });

  it('[B-Effect-coreconc01-67] spawn runs the child up to its first await before it returns', async () => {
    const log: string[] = [];
    const target = scope(
      async (s) => {
        const task = s.spawn(
          op('child')(async () => {
            log.push('first');
            await Promise.resolve();
            log.push('rest');
          }),
        );
        log.push('after spawn');
        await task.done;
        return log.slice();
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({
      kind: 'ok',
      value: ['first', 'after spawn', 'rest'],
    });
  });

  it('[B-Effect-coreconc01-68] aborting a run or leaving the scope aborts the running children and runs both abort listeners', async () => {
    const log: string[] = [];
    const controller = abortController();
    onAbort(controller.signal, () => log.push('parent'));
    const waiting = await started(
      scope(async (s) => {
        s.spawn(watcher('child', log));
        await untilAborted(s.signal);
        return 1;
      }),
      { signal: controller.signal },
    );
    controller.abort('halt');
    await waiting.pending;
    expect(log).toStrictEqual(['parent', 'child:aborted']);
    const left: string[] = [];
    await settledPlain(
      scope(async (s) => {
        s.spawn(watcher('c', left));
        return Promise.resolve(1);
      }),
    );
    expect(left).toStrictEqual(['c:aborted']);
  });

  it('[B-Effect-coreconc01-70] a child that aborts its parent while it starts is still registered, aborted and awaited at close', async () => {
    const log: string[] = [];
    const controller = abortController();
    const cleanup = deferred<undefined>();
    const child = op('child')<never>(async (ctx) => {
      controller.abort('parent');
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      log.push('aborted');
      await cleanup.promise;
      log.push('cleanup end');
      return throwNow(thrown);
    });
    const waiting = await started(
      scope(async (s) => {
        s.spawn(child);
        return Promise.resolve(1);
      }),
      { signal: controller.signal },
    );
    await flushAll();
    expect(waiting.watcher.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await waiting.pending).toStrictEqual({ kind: 'aborted', reason: 'parent' });
    expect(log).toStrictEqual(['aborted', 'cleanup end']);
  });

  it('[B-Effect-coreconc01-71] spawning into a closed scope never runs the work and settles aborted, also when it is shielded', async () => {
    let handle: Scope<never, object> | undefined;
    await settledPlain(
      scope(async (s) => {
        handle = s;
        return Promise.resolve(1);
      }),
    );
    const log: string[] = [];
    const work = op('work')(async () => {
      log.push('ran');
      return Promise.resolve(1);
    });
    const plain = handle?.spawn(work);
    const shielded = handle?.spawn(shield(work));
    expect((await plain?.done)?.kind).toBe('aborted');
    expect((await shielded?.done)?.kind).toBe('aborted');
    expect(log).toStrictEqual([]);
  });

  it('[B-Effect-coreconc01-98] after run settles for an op that spawned and joined a child no timer is left', async () => {
    const timers = (): number =>
      process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const before = timers();
    const target = scope(async (s) => {
      const task = s.spawn(sleeper('c', 1, [], 'x'));
      return task.done;
    });
    expect((await run(target)).kind).toBe('ok');
    await flush();
    await flush();
    expect(timers()).toBe(before);
  });
});
