import { panic } from '@better-effect/kernel';
import { settledOf } from './settled.ts';
import type { Source } from './source.ts';

export type Item<T> = { readonly done: true } | { readonly done: false; readonly value: T };

export const FINISHED: IteratorReturnResult<undefined> = Object.freeze({
  done: true,
  value: undefined,
});

function isStream<T>(source: Source<T>): source is ReadableStream<T> {
  return typeof source !== 'string' && 'getReader' in source;
}

function isAsync<T>(source: Source<T>): source is AsyncIterable<T> {
  return typeof source !== 'string' && Symbol.asyncIterator in source;
}

export function openReader<T>(stream: ReadableStream<T>): AsyncIterator<T, unknown> {
  const reader = stream.getReader();
  let cancelling = false;
  let released = false;
  const release = (): void => {
    released = true;
    reader.releaseLock();
  };
  return {
    next: async () => {
      const read = await settledOf(async () => reader.read());
      const ended = read.status === 'rejected' || read.value.done;
      if (ended && !cancelling) release();
      return read.status === 'rejected' ? panic(read.reason) : read.value;
    },
    return: async () => {
      if (released) return FINISHED;
      cancelling = true;
      const cancelled = await settledOf(async () => reader.cancel());
      release();
      return cancelled.status === 'rejected' ? panic(cancelled.reason) : FINISHED;
    },
  };
}

export function open<T>(source: Source<T>): AsyncIterator<T, unknown> {
  if (isStream(source)) return openReader(source);
  if (isAsync(source)) return source[Symbol.asyncIterator]();
  const iterator: Iterator<T, unknown> = source[Symbol.iterator]();
  return {
    next: async () => Promise.resolve(iterator.next()),
    return: async () => Promise.resolve(iterator.return?.() ?? FINISHED),
  };
}

function isEnd<T>(result: IteratorResult<T, unknown>): result is IteratorReturnResult<unknown> {
  return Boolean(result.done);
}

export function snapshot<T>(result: IteratorResult<T, unknown>): Item<T> {
  const raw: unknown = result;
  if (raw === null || (typeof raw !== 'object' && typeof raw !== 'function')) {
    return panic(new TypeError('stream: the iterator result is not an object'));
  }
  return isEnd(result) ? { done: true } : { done: false, value: result.value };
}
