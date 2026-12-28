import { notImplemented } from '@better-effect/kernel';
import type { Source } from './source.ts';

/**
 * Reads a `ReadableStream` as an async iterable and releases its lock at the end.
 * @see https://better-effect.dev/api/stream/fromReadableStream
 */
export const fromReadableStream: <T>(stream: ReadableStream<T>) => AsyncIterable<T> =
  notImplemented;

/**
 * Gives a `ReadableStream` that pulls one element of the source for each read.
 * @see https://better-effect.dev/api/stream/toReadableStream
 */
export const toReadableStream: <T>(source: Source<T>) => ReadableStream<T> = notImplemented;
