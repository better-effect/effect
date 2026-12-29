import type { Op, Scope, Task } from '@better-effect/kernel';
import { expectEqual, expectType } from '../../kernel/test/support/expect-type.ts';
import type { TaskMap, TaskSlot } from '../src/index.ts';
import { taskMap, taskSlot } from '../src/index.ts';

declare const owner: Scope<'boom', { readonly db: string }>;
declare const map: TaskMap<'boom', { readonly db: string }>;
declare const slot: TaskSlot<'boom', { readonly db: string }>;
declare const signal: AbortSignal;
declare const good: Op<number, 'boom', { readonly db: string }>;
declare const unknownDependency: Op<number, 'boom', { readonly cache: string }>;
declare const undeclaredFailure: Op<number, 'late', { readonly db: string }>;

export const acceptedMakers = (): void => {
  expectType<TaskMap<'boom', { readonly db: string }>>()(taskMap(owner));
  expectType<TaskSlot<'boom', { readonly db: string }>>()(taskSlot(owner));
};

export const acceptedHandles = (): void => {
  expectType<Task<number, 'boom'>>()(map.run('a', good));
  expectType<Task<number, 'boom'>>()(slot.run(good, { ifBusy: 'skip', signal }));
  expectType<Task<unknown, 'boom'> | undefined>()(map.get('a'));
  expectType<Task<unknown, 'boom'> | undefined>()(slot.current);
};

export const acceptedDelete = (): void => {
  const drop: (key: PropertyKey, reason?: unknown) => boolean = map.delete;
  expectType<boolean>()(drop('a'));
  expectType<boolean>()(drop(1, signal));
  expectType<boolean>()(drop(Symbol('key'), null));
  expectEqual<Parameters<typeof map.delete>, [key: PropertyKey, reason?: unknown]>();
  expectEqual<ReturnType<typeof map.delete>, boolean>();
};

export const refusedDependency = (): void => {
  // @ts-expect-error -- [task-map:14] [regression] the scope does not give this dependency
  void map.run('a', unknownDependency);
};

export const refusedFailure = (): void => {
  // @ts-expect-error -- [task-map:14] [regression] the scope does not declare this failure
  void map.run('a', undeclaredFailure);
};

export const refusedIfBusy = (): void => {
  // @ts-expect-error -- [task-map:14] [regression] queue is not an ifBusy value
  void map.run('a', good, { ifBusy: 'queue' });
};

export const refusedKey = (): void => {
  // @ts-expect-error -- [task-map:14] [regression] an object is not a key
  void map.run({}, good);
};

export const refusedSignal = async (): Promise<void> => {
  // @ts-expect-error -- [task-map:14] [regression] whenEmpty takes options, not a bare signal
  await map.whenEmpty(signal);
};
