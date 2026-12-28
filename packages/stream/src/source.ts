/**
 * Everything that an operator can read: an async iterable, a sync iterable or a `ReadableStream`.
 * @see https://better-effect.dev/api/stream/Source
 */
export type Source<T> = AsyncIterable<T> | Iterable<T> | ReadableStream<T>;

/**
 * A function from a source to an async iterable.
 * @see https://better-effect.dev/api/stream/Operator
 */
export type Operator<T, B> = (source: Source<T>) => AsyncIterable<B>;
