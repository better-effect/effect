import type { Err, Ok } from '@better-effect/core';
import { deleteStored, writeStored } from './memo-persist.ts';
import type { MemoPersistOptions, StoreReport } from './memo-persist.ts';
import type { MemoKey } from './memo.ts';

interface Job {
  readonly key: MemoKey;
  readonly step: () => Promise<StoreReport>;
  readonly member: boolean;
  readonly finish: () => void;
}

export interface StoreWrite<A, E> {
  readonly key: MemoKey;
  readonly result: Ok<A> | Err<E>;
  readonly now: number;
  readonly ms: number;
  readonly member: boolean;
}

export interface StoreQueue<A, E> {
  readonly write: (entry: StoreWrite<A, E>) => void;
  readonly written: (entry: StoreWrite<A, E>) => Promise<void>;
  readonly remove: (keys: readonly MemoKey[]) => void;
  readonly mustSkipRead: (key: MemoKey) => boolean;
}

type Pending = () => Promise<void>;

const UNWATCHED = (): void => undefined;

export function storeQueue<A, E>(
  persist: MemoPersistOptions<A, E>,
  capacity: number,
): StoreQueue<A, E> {
  const queues = new Map<MemoKey, Pending[]>();
  const running = new Map<MemoKey, Promise<void>>();
  const unsure = new Set<MemoKey>();

  const doubt = (key: MemoKey): void => {
    unsure.delete(key);
    unsure.add(key);
    while (unsure.size > capacity) {
      for (const oldest of unsure) {
        unsure.delete(oldest);
        break;
      }
    }
  };

  const note = (key: MemoKey, report: StoreReport, member: boolean): void => {
    if (report === 'done') unsure.delete(key);
    else if (report === 'failed' && member) doubt(key);
  };

  const drain = async (key: MemoKey, queue: Pending[]): Promise<void> => {
    for (let next = queue[0]; next !== undefined; next = queue[0]) {
      await next();
      queue.shift();
    }
    queues.delete(key);
    running.delete(key);
  };

  const submit = (jobs: readonly Job[]): void => {
    const idle: [MemoKey, Pending[]][] = [];
    for (const { key, step, member, finish } of jobs) {
      const pending = async (): Promise<void> => {
        note(key, await step(), member);
        finish();
      };
      const queue = queues.get(key);
      if (queue === undefined) {
        const fresh = [pending];
        queues.set(key, fresh);
        idle.push([key, fresh]);
      } else queue.push(pending);
    }
    for (const [key, queue] of idle) running.set(key, drain(key, queue));
  };

  const writeThen = (
    { key, result, now, ms, member }: StoreWrite<A, E>,
    finish: () => void,
  ): void => {
    const step = async (): Promise<StoreReport> => await writeStored(persist, key, result, now, ms);
    submit([{ key, step, member, finish }]);
  };

  const write = (entry: StoreWrite<A, E>): void => {
    writeThen(entry, UNWATCHED);
  };

  const written = async (entry: StoreWrite<A, E>): Promise<void> => {
    const stored = Promise.withResolvers<undefined>();
    writeThen(entry, () => {
      stored.resolve(undefined);
    });
    await stored.promise;
  };

  const remove = (keys: readonly MemoKey[]): void => {
    submit(
      keys.map((key) => ({
        key,
        step: async (): Promise<StoreReport> => await deleteStored(persist, key),
        member: true,
        finish: UNWATCHED,
      })),
    );
  };

  const mustSkipRead = (key: MemoKey): boolean => queues.has(key) || unsure.has(key);

  return { write, written, remove, mustSkipRead };
}
