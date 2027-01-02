import { op, panic, scope, settleSync } from '@better-effect/kernel';
import type { Task } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { early, flushAll, settledPlain } from '../../kernel/test/support/ops.ts';
import { watcher } from '../../kernel/test/support/scope.ts';
import { rejectionOf } from '../../kernel/test/support/thrown-by.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { TaskRunOptions } from '../src/index.ts';
import { taskMap } from '../src/index.ts';
import { failOn, onStop, recording } from './support/task-map.ts';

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
});
