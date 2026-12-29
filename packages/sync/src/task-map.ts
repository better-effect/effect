import { notImplemented } from '@better-effect/kernel';
import type { Op, Scope, Task } from '@better-effect/kernel';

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
  readonly delete: (key: PropertyKey, reason?: unknown) => Promise<void>;
  readonly size: number;
  readonly abort: (reason?: unknown) => Promise<void>;
  readonly whenEmpty: (options?: WhenEmptyOptions) => Promise<void>;
}

/** The `ifBusy` value that `run` uses when the caller gives none. @see https://better-effect.dev/api/sync/DEFAULT_IF_BUSY */
export const DEFAULT_IF_BUSY = 'replace';

/** Makes a task map that starts its tasks in the given scope. @see https://better-effect.dev/api/sync/taskMap */
export const taskMap: <E, R>(scope: Scope<E, R>) => TaskMap<E, R> = notImplemented;
