import { op, scope } from '@better-effect/kernel';
import type { Op, Task } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  early,
  flushAll,
  onAbort,
  returning,
  settledPlain,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { started, stubborn, watcher } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { taskSlot } from '../src/index.ts';

function recording(log: string[], name: string): Op<string> {
  return op(name)(async () => {
    log.push(name);
    return Promise.resolve(name);
  });
}

function onStop(action: () => void): Op<never> {
  return op('on-stop')<never>(async (ctx) => {
    onAbort(ctx.signal, action);
    return untilAborted(ctx.signal);
  });
}

function entering(log: string[]): Op<never> {
  return op('entering')<never>(async (ctx) => {
    log.push('new started');
    return untilAborted(ctx.signal);
  });
}

describe('sync/task-slot', () => {
  it('[task-slot:1] the end of a using block aborts the task and not the scope @DL-172', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(
      async (s) => {
        {
          using slot = taskSlot(s);
          slot.run(watcher('a', log));
        }
        await flushAll();
        seen = { log: [...log], scopeAborted: s.signal.aborted, running: s.size };
        return await Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({ log: ['a:aborted'], scopeAborted: false, running: 0 });
  });

  it('[B-FiberHandle-coreconc02-01] the end of the scope aborts the task once and waits', async () => {
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    let currentNow: (() => unknown) | undefined;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      currentNow = () => slot.current;
      slot.run(watcher('a', log, cleanup.promise));
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target);
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['a:aborted', 'a:cleanup end']);
    expect(currentNow?.()).toBeUndefined();
  });

  it('[B-FiberHandle-coreconc02-02] run replaces by default and skip keeps the running task', async () => {
    const starts: string[] = [];
    const log: string[] = [];
    const order: string[] = [];
    let replaced: unknown;
    let seen: unknown;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      slot.run(watcher('first', log));
      slot.run(
        onStop(() => {
          order.push('old aborted');
        }),
      );
      const next = slot.run(entering(order), { ifBusy: 'replace' });
      replaced = { order: [...order], installed: slot.current === next };
      const skip = slot.run(recording(starts, 'skip'), { ifBusy: 'skip' });
      const skipped = (await skip.done).kind;
      await flushAll();
      seen = { skipped, kept: slot.current === next, log: [...log] };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(replaced).toStrictEqual({ order: ['old aborted', 'new started'], installed: true });
    expect(seen).toStrictEqual({ skipped: 'aborted', kept: true, log: ['first:aborted'] });
    expect(starts).toStrictEqual([]);
  });

  it('[B-FiberHandle-coreconc02-03] a resource is released after the replaced cleanup', async () => {
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    const inner = scope(async (s) => {
      const slot = taskSlot(s);
      slot.run(watcher('old', log, cleanup.promise));
      slot.run(watcher('new', log));
      return Promise.resolve(1);
    });
    const host = op('host')(async (ctx) => {
      await using guard = {
        label: 'resource',
        [Symbol.asyncDispose]: async (): Promise<void> => {
          log.push('resource released');
          return Promise.resolve();
        },
      };
      log.push(`${guard.label} acquired`);
      return await ctx.use(inner);
    });
    const { pending, watcher: state } = await started(host);
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual([
      'resource acquired',
      'old:aborted',
      'new:aborted',
      'old:cleanup end',
      'resource released',
    ]);
  });

  it('[B-FiberHandle-coreconc02-04] run from a cleanup of a closing scope starts nothing', async () => {
    const starts: string[] = [];
    let late: Task<string, never> | undefined;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      slot.run(
        op('closing')<never>(async (ctx) => {
          onAbort(ctx.signal, () => {
            late = slot.run(recording(starts, 'late'));
          });
          return untilAborted(ctx.signal);
        }),
      );
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect((await late?.done)?.kind).toBe('aborted');
    expect(starts).toStrictEqual([]);
  });

  it('[B-FiberHandle-coreconc02-05] current is the handle that run gave', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      const before = slot.current;
      const handle = slot.run(watcher('a', log));
      seen = { before, same: slot.current === handle };
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({ before: undefined, same: true });
  });

  it('[B-FiberHandle-coreconc02-06] only a failure after a replacement fails the scope', async () => {
    const release = deferred<undefined>();
    const log: string[] = [];
    let seen: unknown;
    const failing = op<{ errors: string }>('late-failure')(async (ctx) => {
      await release.promise;
      return ctx.fail('boom');
    });
    const target = scope<number, string>(
      async (s) => {
        const slot = taskSlot(s);
        const first = slot.run(watcher('first', log));
        slot.run(failing);
        const replaced = (await first.done).kind;
        await flushAll();
        seen = { replaced, scopeAborted: s.signal.aborted };
        release.resolve(undefined);
        return 1;
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(seen).toStrictEqual({ replaced: 'aborted', scopeAborted: false });
    expect(log).toStrictEqual(['first:aborted']);
  });

  it('[B-FiberHandle-coreconc02-07] abort waits for the old task and keeps a newer one', async () => {
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      const first = slot.run(watcher('first', log, cleanup.promise));
      const aborting = slot.abort('clear');
      const probe = settledProbe(aborting);
      const next = slot.run(watcher('next', log));
      await flushAll();
      const soon = probe.isDone();
      cleanup.resolve(undefined);
      await aborting;
      seen = { soon, kept: slot.current === next, log: [...log], first: await first.done };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      soon: false,
      kept: true,
      log: ['first:aborted', 'first:cleanup end'],
      first: { kind: 'aborted', reason: 'clear' },
    });
  });

  it('[B-FiberHandle-coreconc02-08] an abort through the handle does not fail the scope', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      const first = slot.run(watcher('first', log));
      first.abort('mine');
      const done = await first.done;
      await flushAll();
      const scopeAborted = s.signal.aborted;
      const next = await slot.run(returning('next')).done;
      seen = { done, scopeAborted, next };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      done: { kind: 'aborted', reason: 'mine' },
      scopeAborted: false,
      next: { kind: 'ok', value: 'next' },
    });
  });

  it('[B-FiberHandle-coreconc02-09] an aborted wait leaves the other wait and the task', async () => {
    const release = deferred<undefined>();
    let seen: unknown;
    const target = scope(async (s) => {
      const slot = taskSlot(s);
      const task = slot.run(stubborn('a', release));
      const controller = abortController();
      const aborted = early(slot.whenEmpty({ signal: controller.signal }));
      const kept = slot.whenEmpty();
      const probe = settledProbe(kept);
      controller.abort('stop');
      const thrown = await rejectionOf(aborted);
      await flushAll();
      const soon = probe.isDone();
      release.resolve(undefined);
      await kept;
      seen = { thrown, soon, task: await task.done };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      thrown: 'stop',
      soon: false,
      task: { kind: 'ok', value: 'late' },
    });
  });
});
