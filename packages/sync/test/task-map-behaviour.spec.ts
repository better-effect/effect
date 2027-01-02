import { fakeClock, op, scope } from '@better-effect/kernel';
import type { Op, Task } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { deferred } from '../../kernel/test/support/deferred.ts';
import {
  early,
  flushAll,
  returning,
  settledPlain,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { sleeper, started, watcher } from '../../kernel/test/support/scope.ts';
import { taskMap } from '../src/index.ts';
import { onStop, recording } from './support/task-map.ts';

function entering(log: string[]): Op<never> {
  return op('entering')<never>(async (ctx) => {
    log.push('new started');
    return untilAborted(ctx.signal);
  });
}

describe('sync/task-map behaviour', () => {
  it('[B-FiberMap-coreconc02-01] a resource is released after the cleanup of a replaced task', async () => {
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    const inner = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('key', watcher('old', log, cleanup.promise));
      tasks.run('key', watcher('new', log));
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

  it('[B-FiberMap-coreconc02-02] a run from the cleanup of a replaced task keeps its task', async () => {
    const starts: string[] = [];
    const log: string[] = [];
    const handles: Task<unknown, never>[] = [];
    let nested: Task<never, never> | undefined;
    let held: unknown;
    let size: number | undefined;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const first = tasks.run(
        'key',
        onStop(() => {
          nested = tasks.run('key', watcher('nested', log));
        }),
      );
      const second = tasks.run('key', recording(starts, 'second'));
      await flushAll();
      held = tasks.get('key');
      size = tasks.size;
      handles.push(first, second);
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(nested).toBeDefined();
    expect(held).toBe(nested);
    expect(size).toBe(1);
    expect(starts).toStrictEqual([]);
    expect(log).toStrictEqual(['nested:aborted']);
    const outcomes = await Promise.all([...handles, nested].map(async (task) => task?.done));
    expect(outcomes.map((outcome) => outcome?.kind)).toStrictEqual([
      'aborted',
      'aborted',
      'aborted',
    ]);
  });

  it('[B-FiberMap-coreconc02-03] the end of an old task removes no newer task', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const old = tasks.run('key', watcher('old', log));
      const next = tasks.run('key', returning('done'));
      const results = [await next.done, (await old.done).kind];
      await flushAll();
      const finished = { results, size: tasks.size, has: tasks.has('key') };
      const stale = tasks.run('other', watcher('stale', log));
      const latest = tasks.run('other', watcher('latest', log));
      await stale.done;
      await flushAll();
      seen = { finished, kept: tasks.get('other') === latest, size: tasks.size };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      finished: { results: [{ kind: 'ok', value: 'done' }, 'aborted'], size: 0, has: false },
      kept: true,
      size: 1,
    });
  });

  it('[B-FiberMap-coreconc02-04] the end of the scope aborts ten tasks and waits for them', async () => {
    const cleanup = deferred<undefined>();
    const log: string[] = [];
    const names = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
    let sizeNow: (() => number) | undefined;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      sizeNow = () => tasks.size;
      for (const name of names) tasks.run(name, watcher(name, log, cleanup.promise));
      return Promise.resolve(1);
    });
    const { pending, watcher: state } = await started(target);
    expect(state.isDone()).toBe(false);
    cleanup.resolve(undefined);
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual([
      ...names.map((name) => `${name}:aborted`),
      ...names.map((name) => `${name}:cleanup end`),
    ]);
    expect(sizeNow?.()).toBe(0);
  });

  it('[B-FiberMap-coreconc02-05] get and has answer at once with the handle of run', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const before = [tasks.get('a'), tasks.has('a')];
      const handle = tasks.run('a', watcher('a', log));
      seen = {
        before,
        same: tasks.get('a') === handle,
        has: tasks.has('a'),
        other: [tasks.get('b'), tasks.has('b')],
      };
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      before: [undefined, false],
      same: true,
      has: true,
      other: [undefined, false],
    });
  });

  it('[B-FiberMap-coreconc02-06] size counts the running tasks and is 0 after the scope', async () => {
    const log: string[] = [];
    let during: number | undefined;
    let sizeNow: (() => number) | undefined;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      sizeNow = () => tasks.size;
      tasks.run('a', watcher('a', log));
      tasks.run('b', watcher('b', log));
      during = tasks.size;
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(during).toBe(2);
    expect(sizeNow?.()).toBe(0);
  });

  it('[B-FiberMap-coreconc02-07] skip on a busy key starts nothing and keeps the old task', async () => {
    const starts: string[] = [];
    const log: string[] = [];
    const order: string[] = [];
    let replaced: unknown;
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run(
        'c',
        onStop(() => {
          order.push('old aborted');
        }),
      );
      const next = tasks.run('c', entering(order), { ifBusy: 'replace' });
      replaced = { order: [...order], installed: tasks.get('c') === next };
      const first = tasks.run('a', watcher('a', log));
      const one = tasks.run('a', recording(starts, 'one'), { ifBusy: 'skip' });
      const two = tasks.run('a', recording(starts, 'two'), { ifBusy: 'skip' });
      tasks.run('b', recording(starts, 'free'), { ifBusy: 'skip' });
      const skipped = [(await one.done).kind, (await two.done).kind];
      await flushAll();
      seen = { skipped, kept: tasks.get('a') === first, log: [...log] };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(replaced).toStrictEqual({ order: ['old aborted', 'new started'], installed: true });
    expect(seen).toStrictEqual({ skipped: ['aborted', 'aborted'], kept: true, log: [] });
    expect(starts).toStrictEqual(['free']);
  });

  it('[B-FiberMap-coreconc02-08] whenEmpty resolves when the last of four tasks has ended', async () => {
    const clock = fakeClock();
    const log: string[] = [];
    const later = deferred<undefined>();
    let size: number | undefined;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      for (const name of ['a', 'b', 'c']) tasks.run(name, sleeper(name, 1000, log, name));
      const waiting = early(tasks.whenEmpty());
      await later.promise;
      tasks.run('d', sleeper('d', 1000, log, 'd'));
      await waiting;
      log.push('empty');
      size = tasks.size;
      return 1;
    });
    const { pending, watcher: state } = await started(target, { clock });
    await clock.advance(500);
    expect(state.isDone()).toBe(false);
    expect(log).toStrictEqual([]);
    later.resolve(undefined);
    await flushAll();
    await clock.advance(500);
    await flushAll();
    expect(log).toStrictEqual(['a', 'b', 'c']);
    expect(state.isDone()).toBe(false);
    await clock.advance(500);
    await flushAll();
    expect(await pending).toStrictEqual({ kind: 'ok', value: 1 });
    expect(log).toStrictEqual(['a', 'b', 'c', 'd', 'empty']);
    expect(size).toBe(0);
  });
});
