import { fakeClock, op, panic, scope, settleSync } from '@better-effect/kernel';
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
  throwNow,
  untilAborted,
} from '../../kernel/test/support/ops.ts';
import { sleeper, started, watcher } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { TaskRunOptions } from '../src/index.ts';
import { taskMap } from '../src/index.ts';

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

function failOn(release: Promise<unknown>, error: string): Op<never, string> {
  return op<{ errors: string }>('fail-on')(async (ctx) => {
    await release;
    return ctx.fail(error);
  });
}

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

function entering(log: string[]): Op<never> {
  return op('entering')<never>(async (ctx) => {
    log.push('new started');
    return untilAborted(ctx.signal);
  });
}

function thrownNow(thunk: () => unknown): unknown {
  const settled = settleSync(thunk);
  return settled.kind === 'defect' ? settled.defect : undefined;
}

function optionsWith(ifBusy: unknown): TaskRunOptions {
  const options: TaskRunOptions = {};
  Reflect.set(options, 'ifBusy', ifBusy);
  return options;
}

describe('sync/task-map', () => {
  it('[task-map:1] a typed failure of one task fails the scope and aborts the other @DL-139', async () => {
    const release = deferred<undefined>();
    const log: string[] = [];
    const target = scope<number, string>(
      async (s) => {
        const tasks = taskMap(s);
        tasks.run('a', watcher('a', log));
        tasks.run('b', failOn(release.promise, 'boom'));
        release.resolve(undefined);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(log).toStrictEqual(['a:aborted']);
  });

  it('[task-map:2] the end of a using block aborts the tasks and not the scope @DL-172', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(
      async (s) => {
        {
          using tasks = taskMap(s);
          tasks.run('a', watcher('a', log));
          tasks.run('b', watcher('b', log));
        }
        await flushAll();
        seen = { log: [...log], scopeAborted: s.signal.aborted, running: s.size };
        return await Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      log: ['a:aborted', 'b:aborted'],
      scopeAborted: false,
      running: 0,
    });
  });

  it('[task-map:3] run after the end of the block starts nothing', async () => {
    const starts: string[] = [];
    let handle: Task<string, never> | undefined;
    let size: number | undefined;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks[Symbol.dispose]();
      handle = tasks.run('a', recording(starts, 'a'));
      size = tasks.size;
      return Promise.resolve(1);
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect((await handle?.done)?.kind).toBe('aborted');
    expect(starts).toStrictEqual([]);
    expect(size).toBe(0);
  });

  it('[task-map:4] an unknown ifBusy is a RangeError that leaves the running task alone', async () => {
    const starts: string[] = [];
    const log: string[] = [];
    let word: unknown;
    let symbol: unknown;
    let seen: unknown;
    let replaced: boolean | undefined;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const first = tasks.run('a', watcher('a', log));
      word = thrownNow(() => tasks.run('a', recording(starts, 'word'), optionsWith('queue')));
      symbol = thrownNow(() =>
        tasks.run('a', recording(starts, 'symbol'), optionsWith(Symbol('queue'))),
      );
      await flushAll();
      seen = { kept: tasks.get('a') === first, size: tasks.size, log: [...log] };
      const next = tasks.run('a', watcher('next', log), optionsWith(null));
      await flushAll();
      replaced = tasks.get('a') === next;
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(word).toBeInstanceOf(RangeError);
    expect(symbol).toBeInstanceOf(RangeError);
    expect(seen).toStrictEqual({ kept: true, size: 1, log: [] });
    expect(replaced).toBe(true);
    expect(starts).toStrictEqual([]);
    expect(log).toStrictEqual(['a:aborted', 'next:aborted']);
  });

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

  it('[task-map:6] an abort of the signal of whenEmpty rejects only the wait', async () => {
    const log: string[] = [];
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      tasks.run('a', watcher('a', log));
      const controller = abortController();
      const waiting = early(tasks.whenEmpty({ signal: controller.signal }));
      controller.abort('stop');
      const thrown = await rejectionOf(waiting);
      await flushAll();
      seen = { thrown, size: tasks.size, log: [...log] };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({ thrown: 'stop', size: 1, log: [] });
  });

  it('[task-map:7] one failure ends 1,000 running tasks with no unhandled rejection', async () => {
    const release = deferred<undefined>();
    let aborts = 0;
    const counted = onStop(() => {
      aborts += 1;
    });
    const handles: Task<unknown, string>[] = [];
    let before: unknown;
    let sizeNow: (() => number) | undefined;
    const target = scope<number, string>(
      async (s) => {
        const tasks = taskMap(s);
        sizeNow = () => tasks.size;
        for (let key = 0; key < 1000; key += 1) handles.push(tasks.run(key, counted));
        before = { size: tasks.size, running: s.size, aborts };
        tasks.run('last', failOn(release.promise, 'boom'));
        release.resolve(undefined);
        return Promise.resolve(1);
      },
      { onExit: 'join' },
    );
    let outcome: unknown;
    const unhandled = await collectUnhandled(async () => {
      outcome = await settledPlain(target);
    });
    expect(before).toStrictEqual({ size: 1000, running: 1000, aborts: 0 });
    expect(outcome).toStrictEqual({ kind: 'failure', error: 'boom' });
    expect(aborts).toBe(1000);
    const ended = await Promise.all(handles.map(async (handle) => handle.done));
    expect(ended.filter((result) => result.kind === 'aborted')).toHaveLength(1000);
    expect(sizeNow?.()).toBe(0);
    expect(unhandled).toStrictEqual([]);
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

  it('[task-map:9] run reads each option once and the signal aborts only its task', async () => {
    const log: string[] = [];
    const starts: string[] = [];
    const error = new Error('signal getter');
    const reads = { ifBusy: 0, signal: 0 };
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const controller = abortController();
      const options: TaskRunOptions = {
        get ifBusy(): 'replace' {
          reads.ifBusy += 1;
          return 'replace';
        },
        get signal(): AbortSignal {
          reads.signal += 1;
          return controller.signal;
        },
      };
      const a = tasks.run('a', watcher('a', log), options);
      const b = tasks.run('b', watcher('b', log));
      const thrown = thrownNow(() =>
        tasks.run('b', recording(starts, 'never'), {
          get signal(): AbortSignal {
            return panic(error);
          },
        }),
      );
      controller.abort('only-a');
      const done = await a.done;
      await flushAll();
      seen = {
        thrown,
        done,
        kept: tasks.get('b') === b,
        log: [...log],
        scopeAborted: s.signal.aborted,
      };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      thrown: error,
      done: { kind: 'aborted', reason: 'only-a' },
      kept: true,
      log: ['a:aborted'],
      scopeAborted: false,
    });
    expect(reads).toStrictEqual({ ifBusy: 1, signal: 1 });
    expect(starts).toStrictEqual([]);
  });

  it('[task-map:10] a start that throws or is already aborted leaves no entry', async () => {
    const log: string[] = [];
    const starts: string[] = [];
    const error = new Error('name getter');
    const broken = op('broken')(async () => Promise.resolve(1));
    Object.defineProperty(broken, 'name', { get: () => panic(error) });
    let seen: unknown;
    const target = scope(async (s) => {
      const tasks = taskMap(s);
      const first = tasks.run('a', watcher('a', log));
      const thrown = thrownNow(() => tasks.run('a', broken));
      const entry = { has: tasks.has('a'), size: tasks.size };
      const controller = abortController();
      controller.abort('early');
      const late = tasks.run('c', recording(starts, 'c'), { signal: controller.signal });
      const empty = settledProbe(tasks.whenEmpty());
      await flushAll();
      seen = {
        thrown,
        entry,
        first: (await first.done).kind,
        late: await late.done,
        hasLate: tasks.has('c'),
        empty: empty.isDone(),
      };
      return 1;
    });
    expect(await settledPlain(target)).toStrictEqual({ kind: 'ok', value: 1 });
    expect(seen).toStrictEqual({
      thrown: error,
      entry: { has: false, size: 0 },
      first: 'aborted',
      late: { kind: 'aborted', reason: 'early' },
      hasLate: false,
      empty: true,
    });
    expect(starts).toStrictEqual([]);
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
