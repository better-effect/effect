import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { scope } from '../../kernel/src/scope.ts';
import type { Scope, Task } from '../../kernel/src/types.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { manualClock } from '../../kernel/test/support/manual-clock.ts';
import {
  flush,
  flushAll,
  returning,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { shield } from '../src/shield.ts';
import {
  failingAs,
  sleeper,
  started,
  stubborn,
  thrownByChild,
  watcher,
} from '../../kernel/test/support/scope.ts';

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
    const parent = (async () => {
      await rejectionOf(untilAborted(controller.signal));
      log.push('parent');
    })();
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
    await parent;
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

  it('[B-Scope-coreconc02-01] the child cleanup completes before the scope settles and the enclosing resource is disposed afterwards', async () => {
    const order: string[] = [];
    const target = op('outer')(async (ctx) => {
      await using held = {
        async [Symbol.asyncDispose]() {
          order.push('resource disposed');
          return Promise.resolve();
        },
      };
      expect(held).toBeDefined();
      await ctx.use(
        scope(
          async (s) => {
            s.spawn(
              op('child')<never>(async (c) => {
                const thrown = await rejectionOf(untilAborted(c.signal));
                await Promise.resolve();
                order.push('child cleanup');
                return throwNow(thrown);
              }),
            );
            return Promise.resolve(1);
          },
          { onExit: 'abort' },
        ),
      );
      return 'done';
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 'done' });
    expect(order).toStrictEqual(['child cleanup', 'resource disposed']);
  });

  it('[B-Scope-coreconc02-02] an aborted child runs its async cleanup once, before the parent resumes and without running later body code', async () => {
    const log: string[] = [];
    const target = scope(async (s) => {
      const child = s.spawn(
        op('child')(async (ctx) => {
          log.push('acquired');
          try {
            await untilAborted(ctx.signal);
          } finally {
            log.push('cleanup start');
            await Promise.resolve();
            log.push('cleanup end');
          }
          log.push('after');
          return 1;
        }),
      );
      child.abort('r');
      const outcome = await child.done;
      log.push('parent resumed');
      return outcome.kind;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 'aborted' });
    expect(log).toStrictEqual(['acquired', 'cleanup start', 'cleanup end', 'parent resumed']);
  });

  it('[B-Scope-coreconc02-03] [B-scope-misc02-01] a child that aborts its starter on its first step stays owned by the scope until its cleanup is done', async () => {
    const starterControl = abortController();
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    const bodyDone = deferred<undefined>();
    let task: Task<number, never> | undefined;
    let starter: unknown;
    const child = op('child')<number>(async (ctx) => {
      starterControl.abort('starter');
      log.push('started');
      const thrown = await rejectionOf(untilAborted(ctx.signal));
      log.push('aborted');
      await cleanup.promise;
      log.push('cleanup end');
      return throwNow(thrown);
    });
    const waiting = await started(
      scope(async (s) => {
        starter = await settledPlain(
          op('starter')<never>(async (ctx) => {
            task = s.spawn(child);
            return untilAborted(ctx.signal);
          }),
          { signal: starterControl.signal },
        );
        await bodyDone.promise;
        return 1;
      }),
    );
    await flushAll();
    expect(starter).toMatchObject({ kind: 'aborted' });
    expect(log).toStrictEqual(['started']);
    bodyDone.resolve(undefined);
    await flushAll();
    expect(waiting.watcher.isDone()).toBe(false);
    expect(log).toStrictEqual(['started', 'aborted']);
    cleanup.resolve(undefined);
    expect(await waiting.pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect((await task?.done)?.kind).toBe('aborted');
    expect(log).toStrictEqual(['started', 'aborted', 'cleanup end']);
  });

  it('[B-FiberSet-coreconc02-02] a scope that exits with abort cancels and awaits all ten children, and a joining scope waits for the caller or s.abort()', async () => {
    const countingChild = (counter: { count: number }) =>
      op('counting')<never>(async (ctx) => {
        const thrown = await rejectionOf(untilAborted(ctx.signal));
        await Promise.resolve();
        counter.count += 1;
        return throwNow(thrown);
      });
    for (const options of [{ onExit: 'abort' } as const, undefined]) {
      const counter = { count: 0 };
      const outcome = await settledPlain(
        scope(async (s) => {
          for (let index = 0; index < 10; index += 1) s.spawn(countingChild(counter));
          return Promise.resolve('body');
        }, options),
      );
      expect(outcome).toStrictEqual({ kind: 'ok', value: 'body' });
      expect(counter.count).toBe(10);
    }
    const callbackCounter = { count: 0 };
    await settledPlain(
      scope(async (s) => {
        [1, 2, 3].map(() => s.spawn(countingChild(callbackCounter)));
        return Promise.resolve(1);
      }),
    );
    expect(callbackCounter.count).toBe(3);
    const joinController = abortController();
    const joinCounter = { count: 0 };
    const joining = await started(
      scope(
        async (s) => {
          for (let index = 0; index < 10; index += 1) s.spawn(countingChild(joinCounter));
          return Promise.resolve(1);
        },
        { onExit: 'join' },
      ),
      { signal: joinController.signal },
    );
    await flushAll();
    expect(joining.watcher.isDone()).toBe(false);
    expect(joinCounter.count).toBe(0);
    joinController.abort('release');
    expect(await joining.pending).toStrictEqual({ kind: 'aborted', reason: 'release' });
    expect(joinCounter.count).toBe(10);
    const callerController = abortController();
    const callerCounter = { count: 0 };
    const callerAbort = await started(
      scope(
        async (s) => {
          s.spawn(countingChild(callerCounter));
          return Promise.resolve(1);
        },
        { onExit: 'join' },
      ),
      { signal: callerController.signal },
    );
    await flushAll();
    expect(callerAbort.watcher.isDone()).toBe(false);
    expect(callerCounter.count).toBe(0);
    callerController.abort('halt');
    expect(await callerAbort.pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
    expect(callerCounter.count).toBe(1);
    const abortCounter = { count: 0 };
    const viaAbort = await settledPlain(
      scope(
        async (s) => {
          s.spawn(countingChild(abortCounter));
          await s.abort();
          return 1;
        },
        { onExit: 'join' },
      ),
    );
    expect(viaAbort).toStrictEqual({ kind: 'ok', value: 1 });
    expect(abortCounter.count).toBe(1);
  });

  it('[B-FiberSet-coreconc02-03] the first child failure aborts the siblings and the scope settles with it', async () => {
    const log: string[] = [];
    const bodyGate = deferred<undefined>();
    const siblingAborted = deferred<undefined>();
    const target = scope<number, string>(async (s) => {
      s.spawn(
        op<{ errors: string }>('sibling')<never>(async (ctx) => {
          await rejectionOf(untilAborted(ctx.signal));
          log.push('sibling aborted');
          siblingAborted.resolve(undefined);
          return ctx.fail('second');
        }),
      );
      await flush();
      log.push('spawning failure');
      s.spawn(failingAs('fail', 'fail'));
      await bodyGate.promise;
      log.push('body resumed');
      return 1;
    });
    const running = await started(target);
    await siblingAborted.promise;
    expect(log).toStrictEqual(['spawning failure', 'sibling aborted']);
    expect(running.watcher.isDone()).toBe(false);
    bodyGate.resolve(undefined);
    expect(await running.pending).toStrictEqual({
      kind: 'failure',
      error: 'fail',
      errors: ['second'],
    });
  });

  it('[B-FiberSet-coreconc02-04] s.size counts the running children and is 0 after the scope exits', async () => {
    const gateA = deferred<undefined>();
    const gateB = deferred<undefined>();
    const sizes: number[] = [];
    let handle: Scope<never, object> | undefined;
    await settledPlain(
      scope(
        async (s) => {
          handle = s;
          const a = s.spawn(stubborn('a', gateA));
          const b = s.spawn(stubborn('b', gateB));
          sizes.push(s.size);
          gateA.resolve(undefined);
          await a.done;
          sizes.push(s.size);
          gateB.resolve(undefined);
          await b.done;
          return 1;
        },
        { onExit: 'join' },
      ),
    );
    expect(sizes).toStrictEqual([2, 1]);
    expect(handle?.size).toBe(0);
  });

  it('[B-FiberSet-coreconc02-05] a joining scope waits for four sleeping children on the fake clock and an aborting one does not', async () => {
    const clock = manualClock();
    const log: string[] = [];
    const body = async (s: Scope<never, object>): Promise<string> => {
      for (let index = 0; index < 4; index += 1)
        s.spawn(sleeper('c', 1000, log, `c${String(index)}`));
      return Promise.resolve('body');
    };
    const joining = await started(scope(body, { onExit: 'join' }), { clock });
    await clock.advance(500);
    expect(joining.watcher.isDone()).toBe(false);
    await clock.advance(500);
    expect(await joining.pending).toStrictEqual({ kind: 'ok', value: 'body' });
    expect(log).toHaveLength(4);
    log.splice(0);
    const aborting = await started(scope(body, { onExit: 'abort' }), { clock: manualClock() });
    expect(await aborting.pending).toStrictEqual({ kind: 'ok', value: 'body' });
    expect(log).toStrictEqual([]);
  });

  it('[B-Scope-coreconc03-05] a finished child or nested scope is forgotten by its parent', async () => {
    const throwingCleanup = op('child')<never>(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(thrownByChild);
    });
    const slowCleanup = deferred<undefined>();
    const sizes: number[] = [];
    const target = scope(async (s) => {
      const normal = s.spawn(returning('v'));
      await normal.done;
      sizes.push(s.size);
      const nested = s.spawn(scope(async () => Promise.resolve(1)));
      await nested.done;
      sizes.push(s.size);
      const slow = s.spawn(watcher('slow', [], slowCleanup.promise));
      slow.abort('r');
      slowCleanup.resolve(undefined);
      await slow.done;
      sizes.push(s.size);
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(sizes).toStrictEqual([0, 0, 0]);
    const brokenSizes: number[] = [];
    const brokenTarget = scope(async (s) => {
      const broken = s.spawn(throwingCleanup);
      broken.abort('r');
      expect(await broken.done).toMatchObject({ kind: 'defect', defect: thrownByChild });
      brokenSizes.push(s.size);
      return 1;
    });
    expect(await settledPlain(brokenTarget)).toMatchObject({ kind: 'defect' });
    expect(brokenSizes).toStrictEqual([0]);
  });
});
