import { notImplemented } from '@better-effect/kernel';
import type { Op, Scope, Task } from '@better-effect/kernel';
import type { TaskRunOptions, WhenEmptyOptions } from './task-map.ts';

/** Runs one task at a time in a scope and aborts it when its block ends. @see https://better-effect.dev/api/sync/TaskSlot */
export interface TaskSlot<E, R> extends Disposable {
  readonly run: <A>(target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
  readonly current: Task<unknown, E> | undefined;
  readonly abort: (reason?: unknown) => Promise<void>;
  readonly whenEmpty: (options?: WhenEmptyOptions) => Promise<void>;
}

/** Makes a task slot that starts its task in the given scope. @see https://better-effect.dev/api/sync/taskSlot */
export const taskSlot: <E, R>(scope: Scope<E, R>) => TaskSlot<E, R> = notImplemented;
