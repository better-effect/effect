import { op, scope, settleSync } from '@better-effect/kernel';
import type { Op, Task } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  flushAll,
  returning,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { started, watcher } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { taskMap } from '../src/index.ts';
import { failOn, onStop, recording } from './support/task-map.ts';

function actingAtStart(
  name: string,
  act: () => void,
  log: string[],
  cleanup: Promise<unknown>,
): Op<never> {
  return op(name)<never>(async (ctx) => {
    act();
    const thrown = await rejectionOf(untilAborted(ctx.signal));
    log.push(`${name}:aborted`);
    await cleanup;
    log.push(`${name}:cleanup end`);
    return throwNow(thrown);
  });
}

describe('sync/task-map', () => {
  it('[task-map:5] delete returns before cleanup and abort waits for cleanup', async () => {
    const cleanup = deferred<undefined>();
    const restB = deferred<undefined>();
    const restC = deferred<undefined>();
    const log: string[] = [];
    let deleted: unknown;
    let stopped: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const a = tasks.run('a', watcher('a', log, cleanup.promise));
      const b = tasks.run('b', watcher('b', log, restB.promise));
      const c = tasks.run('c', watcher('c', log, restC.promise));
      const deletion = settleSync((): unknown => tasks.delete('a', 'gone'));
      const pending = settledProbe(a.done);
      await flushAll();
      const during = { done: pending.isDone(), held: tasks.get('a') === a, size: tasks.size };
      cleanup.resolve(undefined);
      a.abort('fallback');
      const result = await a.done;
      deleted = {
        deletion,
        during,
        log: [...log],
        a: result,
        keys: [tasks.has('a'), tasks.has('b'), tasks.has('c')],
        size: tasks.size,
      };
      const aborting = tasks.abort('all');
      const abortion = settledProbe(aborting);
      await flushAll();
      const soon = abortion.isDone();
      const signalled = log.slice(2);
      restB.resolve(undefined);
      await flushAll();
      const afterFirst = abortion.isDone();
      restC.resolve(undefined);
      await aborting;
      const ended = { log: log.slice(2), size: tasks.size };
      stopped = { soon, signalled, afterFirst, ended, b: await b.done, c: await c.done };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(deleted).toStrictEqual({
      deletion: { kind: 'ok', value: true },
      during: { done: false, held: true, size: 3 },
      log: ['a:aborted', 'a:cleanup end'],
      a: { kind: 'aborted', reason: 'gone' },
      keys: [false, true, true],
      size: 2,
    });
    expect(stopped).toStrictEqual({
      soon: false,
      signalled: ['b:aborted', 'c:aborted'],
      afterFirst: false,
      ended: { log: ['b:aborted', 'c:aborted', 'b:cleanup end', 'c:cleanup end'], size: 0 },
      b: { kind: 'aborted', reason: 'all' },
      c: { kind: 'aborted', reason: 'all' },
    });

    const replacedCleanup = deferred<undefined>();
    const replacedLog: string[] = [];
    let replacedSoon: boolean | undefined;
    const replacedTarget = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', watcher('old', replacedLog, replacedCleanup.promise));
      tasks.run('a', watcher('new', replacedLog));
      const aborting = tasks.abort('all');
      const probe = settledProbe(aborting);
      await flushAll();
      replacedSoon = probe.isDone();
      replacedCleanup.resolve(undefined);
      await aborting;
      return 1;
    });
    expect(await settledPlain(replacedTarget)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(replacedSoon).toBe(false);
    expect(replacedLog).toStrictEqual(['old:aborted', 'new:aborted', 'old:cleanup end']);
  });

  it('[task-map:8] a defect in a cleanup wins and keeps the typed failure in errors', async () => {
    const release = deferred<undefined>();
    const bug = new Error('cleanup broke');
    const broken = op('broken-cleanup')<never>(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(bug);
    });
    const target = scope<number, string>(
      async (s) => {
        const tasks = taskMap(s);
        tasks.run('a', broken);
        tasks.run('b', failOn(release.promise, 'boom'));
        release.resolve(undefined);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({
      kind: 'defect',
      defect: bug,
      errors: ['boom'],
    });
  });

  it('[task-map:11] whenEmpty waits for the cleanup of a replaced task when size is 0', async () => {
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', watcher('old', log, cleanup.promise));
      await tasks.run('a', returning('new')).done;
      await flushAll();
      const size = tasks.size;
      const waiting = tasks.whenEmpty();
      const probe = settledProbe(waiting);
      await flushAll();
      const settledEarly = probe.isDone();
      cleanup.resolve(undefined);
      await waiting;
      seen = { size, settledEarly, log: [...log] };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      size: 0,
      settledEarly: false,
      log: ['old:aborted', 'old:cleanup end'],
    });
  });

  it('[task-map:12] run from a cleanup while the block ends starts nothing', async () => {
    const starts: string[] = [];
    let nested: Task<string, never> | undefined;
    let sizeNow: (() => number) | undefined;
    let size: number | undefined;
    const target = scope(
      async (s) => {
        {
          using tasks = taskMap(s);
          sizeNow = () => tasks.size;
          tasks.run(
            'a',
            onStop(() => {
              nested = tasks.run('b', recording(starts, 'nested'));
            }),
          );
        }
        await flushAll();
        size = sizeNow();
        return await Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect((await nested?.done)?.kind).toBe('aborted');
    expect(starts).toStrictEqual([]);
    expect(size).toBe(0);
  });

  it('[task-map:13] the scope waits for a task that was stopped while it started', async () => {
    const callerCleanup = deferred<undefined>();
    const callerLog: string[] = [];
    const controller = abortController();
    const abortCaller = (): void => {
      controller.abort('by-caller');
    };
    const aborted = scope(
      async (s) => {
        const tasks = taskMap(s);
        tasks.run('a', actingAtStart('a', abortCaller, callerLog, callerCleanup.promise));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const caller = await started(aborted, { signal: controller.signal });
    expect(caller.watcher.isDone()).toBe(false);
    expect(callerLog).toStrictEqual(['a:aborted']);
    callerCleanup.resolve(undefined);
    expect(await caller.pending).toStrictEqual({ kind: 'aborted', reason: 'by-caller' });
    expect(callerLog).toStrictEqual(['a:aborted', 'a:cleanup end']);

    const cleanup = deferred<undefined>();
    const log: string[] = [];
    let handle: Task<never, never> | undefined;
    let deletion: unknown;
    const deleted = scope(
      async (s) => {
        const tasks = taskMap(s);
        const deleteItself = (): void => {
          deletion = tasks.delete('b', 'by-delete');
        };
        handle = tasks.run('b', actingAtStart('b', deleteItself, log, cleanup.promise));
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    const own = await started(deleted);
    const settledEarly = own.watcher.isDone();
    handle?.abort('fallback');
    cleanup.resolve(undefined);
    expect(deletion).toBe(true);
    expect(settledEarly).toBe(false);
    expect(await own.pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['b:aborted', 'b:cleanup end']);
    expect(await handle?.done).toStrictEqual({ kind: 'aborted', reason: 'by-delete' });
  });
});
