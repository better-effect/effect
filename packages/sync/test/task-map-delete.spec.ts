import { op, scope, settleSync } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  flushAll,
  onAbort,
  returning,
  settledPlain,
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { watcher } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { settledProbe } from '../../kernel/test/support/unhandled.ts';
import { taskMap } from '../src/index.ts';

function upload(signals: AbortSignal[]): Op<never> {
  return op('upload')<never>(async (ctx) => {
    signals.push(ctx.signal);
    return untilAborted(ctx.signal);
  });
}

function domName(reason: unknown): unknown {
  return reason instanceof DOMException ? reason.name : reason;
}

describe('sync/task-map delete', () => {
  it('[B-FiberMap-coreconc02-09] only the selected upload receives the reason', async () => {
    const signals: AbortSignal[] = [];
    let reads = 0;
    const reason = {
      get file(): never {
        reads += 1;
        return throwNow(new Error('unexpected read'));
      },
    };
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', upload(signals));
      const b = tasks.run('b', upload(signals));
      const found = tasks.delete('a', reason);
      seen = {
        found,
        stopped: signals[0]?.aborted,
        same: signals[0]?.reason === reason,
        other: signals[1]?.aborted,
        kept: tasks.get('b') === b,
        failed: s.signal.aborted,
      };
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(reads).toBe(0);
    expect(seen).toStrictEqual({
      found: true,
      stopped: true,
      same: true,
      other: false,
      kept: true,
      failed: false,
    });
  });

  it('[B-FiberMap-coreconc02-10] a missing key leaves the running upload alone', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const a = tasks.run('a', upload(signals));
      const found = tasks.delete('b', 'gone');
      seen = [found, signals[0]?.aborted, tasks.get('a') === a, tasks.has('b'), tasks.size];
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual([false, false, true, false, 1]);
  });

  it('[B-FiberMap-coreconc02-11] omitting the reason gives the platform AbortError', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run(1, upload(signals));
      const found = tasks.delete(1);
      seen = { found, reason: domName(signals[0]?.reason) };
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({ found: true, reason: 'AbortError' });
  });

  it('[B-FiberMap-coreconc02-12] delete returns a boolean while cleanup is pending', async () => {
    const log: string[] = [];
    const release = deferred<undefined>();
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const key = Symbol('a');
      const a = tasks.run(key, watcher('a', log, release.promise));
      const empty = settledProbe(tasks.whenEmpty());
      const deletion = settleSync((): unknown => tasks.delete(key));
      const found: unknown = deletion.kind === 'ok' ? deletion.value : undefined;
      const during = [found, typeof found, tasks.has(key), tasks.size];
      await flushAll();
      seen = { during, waiting: empty.isDone(), log: [...log] };
      release.resolve(undefined);
      a.abort();
      await tasks.whenEmpty();
      return tasks.size;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 0 });
    expect(seen).toStrictEqual({
      during: [true, 'boolean', true, 1],
      waiting: false,
      log: ['a:aborted'],
    });
    expect(log).toStrictEqual(['a:aborted', 'a:cleanup end']);
  });

  it('[tm-delete:1] explicit undefined gives AbortError like B-FiberMap-coreconc02-11', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', upload(signals));
      const found = tasks.delete('a', undefined);
      seen = { found, reason: domName(signals[0]?.reason) };
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({ found: true, reason: 'AbortError' });
  });

  it('[tm-delete:2] a second delete keeps the first reason (B-FiberMap-coreconc02-09)', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', upload(signals));
      const first = tasks.delete('a', null);
      const second = tasks.delete('a', 'other');
      seen = [first, second, signals[0]?.reason, tasks.has('a')];
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual([true, true, null, true]);
  });

  it('[tm-delete:3] only the replacement gets the reason (B-FiberMap-coreconc02-09)', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', upload(signals));
      tasks.run('a', upload(signals));
      const previous: unknown = signals[0]?.reason;
      const found = tasks.delete('a', 'latest');
      seen = [found, signals[0]?.reason === previous, signals[1]?.reason];
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual([true, true, 'latest']);
  });

  it('[tm-delete:4] after disposal the entry ends with cleanup (B-FiberMap-coreconc02-10)', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const a = tasks.run('a', upload(signals));
      tasks[Symbol.dispose]();
      const reason: unknown = signals[0]?.reason;
      const held = tasks.delete('a', 'late');
      await a.done;
      await tasks.whenEmpty();
      seen = [held, signals[0]?.reason === reason, tasks.delete('a'), tasks.size];
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual([true, true, false, 0]);
  });

  it('[tm-delete:5] a run from the abort listener keeps the key (B-FiberMap-coreconc02-09)', async () => {
    const signals: AbortSignal[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const child = op('child')<never>(async (ctx) => {
        onAbort(ctx.signal, () => {
          tasks.run('a', upload(signals));
        });
        return untilAborted(ctx.signal);
      });
      const old = tasks.run('a', child);
      const found = tasks.delete('a', 'old');
      const next = tasks.get('a');
      await flushAll();
      seen = [found, next !== old, tasks.get('a') === next, signals[0]?.aborted, tasks.size];
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual([true, true, true, false, 1]);
  });

  it('[tm-delete:6] a finished child has no entry (B-FiberMap-coreconc02-10)', async () => {
    let found: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      await tasks.run('a', returning(1)).done;
      await tasks.whenEmpty();
      found = tasks.delete('a');
      return tasks.size;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 0 });
    expect(found).toBe(false);
  });

  it('[tm-delete:10] a cleanup defect reaches the scope (B-FiberMap-coreconc02-12)', async () => {
    const bug = new Error('cleanup');
    let found: unknown;
    const broken = op('broken-cleanup')<never>(async (ctx) => {
      await rejectionOf(untilAborted(ctx.signal));
      return throwNow(bug);
    });
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', broken);
      found = tasks.delete('a');
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'defect', defect: bug });
    expect(found).toBe(true);
  });
});
