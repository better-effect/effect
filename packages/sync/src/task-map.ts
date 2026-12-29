import { panic, settleSync } from '@better-effect/kernel';
import type { Op, Scope, Task } from '@better-effect/kernel';
import { gate } from './gate.ts';

/** The options of `TaskMap.run` and `TaskSlot.run`. @see https://better-effect.dev/api/sync/TaskRunOptions */
export interface TaskRunOptions {
  readonly ifBusy?: 'replace' | 'skip';
  readonly signal?: AbortSignal;
}

/** The options of `TaskMap.whenEmpty` and `TaskSlot.whenEmpty`. @see https://better-effect.dev/api/sync/WhenEmptyOptions */
export interface WhenEmptyOptions {
  readonly signal?: AbortSignal;
}

/** Runs one task per key in a scope and aborts the running tasks when its block ends. @see https://better-effect.dev/api/sync/TaskMap */
export interface TaskMap<E, R> extends Disposable {
  readonly run: <A>(key: PropertyKey, target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
  readonly get: (key: PropertyKey) => Task<unknown, E> | undefined;
  readonly has: (key: PropertyKey) => boolean;
  readonly delete: (key: PropertyKey, reason?: unknown) => boolean;
  readonly size: number;
  readonly abort: (reason?: unknown) => Promise<void>;
  readonly whenEmpty: (options?: WhenEmptyOptions) => Promise<void>;
}

/** The `ifBusy` value that `run` uses when the caller gives none. @see https://better-effect.dev/api/sync/DEFAULT_IF_BUSY */
export const DEFAULT_IF_BUSY = 'replace';

interface Child<E> {
  readonly ended: PromiseWithResolvers<undefined>;
  task?: Task<unknown, E>;
  stop?: { readonly reason: unknown };
}

function halt<E>(child: Child<E>, reason: unknown): void {
  child.stop ??= { reason };
  child.task?.abort(child.stop.reason);
}

function attach<E>(child: Child<E>, task: Task<unknown, E>): void {
  child.task = task;
  if (child.stop !== undefined) task.abort(child.stop.reason);
}

function unstarted(): Task<never, never> {
  const reason = new DOMException('the task did not start', 'AbortError');
  return { done: Promise.resolve({ kind: 'aborted', reason }), abort: () => undefined };
}

function knownIfBusy(value: unknown): 'replace' | 'skip' {
  if (value === 'replace' || value === 'skip') return value;
  return panic(new RangeError(`run: ifBusy must be replace or skip, got ${String(value)}`));
}

/** Makes a task map that starts its tasks in the given scope. @see https://better-effect.dev/api/sync/taskMap */
export function taskMap<E, R>(scope: Scope<E, R>): TaskMap<E, R> {
  const current = new Map<PropertyKey, Child<E>>();
  const running = new Set<Child<E>>();
  const empty = gate({ startOpen: true });
  let disposed = false;

  function claim(key: PropertyKey): Child<E> {
    const busy = current.get(key);
    const child: Child<E> = { ended: Promise.withResolvers<undefined>() };
    current.set(key, child);
    running.add(child);
    empty.close();
    if (busy !== undefined) halt(busy, undefined);
    return child;
  }

  function forget(key: PropertyKey, child: Child<E>): void {
    if (current.get(key) === child) current.delete(key);
    running.delete(child);
    if (running.size === 0) empty.open();
  }

  function refuse(key: PropertyKey, child: Child<E>): void {
    child.ended.resolve(undefined);
    forget(key, child);
  }

  async function watch(
    key: PropertyKey,
    child: Child<E>,
    task: Task<unknown, E>,
  ): Promise<undefined> {
    await task.done;
    forget(key, child);
    return undefined;
  }

  function run<A>(key: PropertyKey, target: Op<A, E, R>, options?: TaskRunOptions): Task<A, E> {
    const given = options?.ifBusy ?? DEFAULT_IF_BUSY;
    const signal = options?.signal;
    const ifBusy = knownIfBusy(given);
    if (disposed || (ifBusy === 'skip' && current.has(key))) return unstarted();
    const child = claim(key);
    if (child.stop !== undefined) {
      refuse(key, child);
      return unstarted();
    }
    const started = settleSync(() => scope.spawn(target, signal === undefined ? {} : { signal }));
    if (started.kind === 'defect') {
      refuse(key, child);
      return panic(started.defect);
    }
    attach(child, started.value);
    child.ended.resolve(watch(key, child, started.value));
    return started.value;
  }

  async function stop(children: readonly Child<E>[], reason: unknown): Promise<void> {
    for (const child of children) halt(child, reason);
    await Promise.all(children.map(async (child) => child.ended.promise));
  }

  return Object.freeze({
    run,
    get: (key: PropertyKey) => current.get(key)?.task,
    has: (key: PropertyKey) => current.has(key),
    delete: (key: PropertyKey, reason?: unknown) => {
      const child = current.get(key);
      if (child === undefined) return false;
      halt(child, reason);
      return true;
    },
    get size() {
      return current.size;
    },
    abort: async (reason?: unknown) => stop([...running], reason),
    whenEmpty: empty.wait,
    [Symbol.dispose]: () => {
      disposed = true;
      for (const child of running) halt(child, undefined);
    },
  });
}
