import type { Source } from './source.ts';
import { transform } from './transform.ts';

function passed<T>(source: Source<T>): AsyncIterable<T> {
  return transform<T, T>(source, async (value) => Promise.resolve({ kind: 'yield', value }));
}

/**
 * Reads a `ReadableStream` as an async iterable and releases its lock at the end.
 * @see https://better-effect.dev/api/stream/fromReadableStream
 */
export function fromReadableStream<T>(stream: ReadableStream<T>): AsyncIterable<T> {
  return passed(stream);
}

/**
 * Gives a `ReadableStream` that pulls one element of the source for each read.
 * @see https://better-effect.dev/api/stream/toReadableStream
 */
export function toReadableStream<T>(source: Source<T>): ReadableStream<T> {
  const upstream = passed(source)[Symbol.asyncIterator]();
  return new ReadableStream<T>(
    {
      pull: async (controller) => {
        const result = await upstream.next();
        if (result.done === true) controller.close();
        else controller.enqueue(result.value);
      },
      cancel: async () => {
        await upstream.return?.();
      },
    },
    { highWaterMark: 0 },
  );
}
