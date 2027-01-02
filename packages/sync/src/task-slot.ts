import type { Op, Scope, Task } from '@better-effect/kernel';
import { taskMap } from './task-map.ts';
import type { TaskMap, TaskRunOptions } from './task-map.ts';

/** Runs one task at a time in a scope and aborts it when its block ends. @see https://better-effect.dev/api/sync/TaskSlot */
export interface TaskSlot<E, R> extends Disposable, Pick<TaskMap<E, R>, 'abort' | 'whenEmpty'> {
  readonly run: <A>(target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
  readonly current: Task<unknown, E> | undefined;
}

const SLOT_KEY = 'slot';

/** Makes a task slot that starts its task in the given scope. @see https://better-effect.dev/api/sync/taskSlot */
export function taskSlot<E, R>(scope: Scope<E, R>): TaskSlot<E, R> {
  const tasks = taskMap(scope);
  return Object.freeze({
    run: <A>(target: Op<A, E, R>, options?: TaskRunOptions) => tasks.run(SLOT_KEY, target, options),
    get current() {
      return tasks.get(SLOT_KEY);
    },
    abort: tasks.abort,
    whenEmpty: tasks.whenEmpty,
    [Symbol.dispose]: tasks[Symbol.dispose],
  });
}
