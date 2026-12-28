import { notImplemented } from '@better-effect/kernel';
import type { Operator } from './source.ts';

/**
 * Gives the awaited result of `project` for each element, one element at a time.
 * @see https://better-effect.dev/api/stream/map
 */
export const map: <T, B>(
  project: (
    value: T,
    index: number,
    context: { readonly signal: AbortSignal },
  ) => B | PromiseLike<B>,
) => Operator<T, B> = notImplemented;

/**
 * Keeps the elements for which `predicate` gives a truthy value.
 * @see https://better-effect.dev/api/stream/filter
 */
export const filter: {
  <T, S extends T>(predicate: (value: T, index: number) => value is S): Operator<T, S>;
  <T>(predicate: (value: T, index: number) => unknown): Operator<T, T>;
} = notImplemented;

/**
 * Awaits `effect` for each element and passes the element on unchanged.
 * @see https://better-effect.dev/api/stream/tap
 */
export const tap: <T>(
  effect: (value: T, index: number, context: { readonly signal: AbortSignal }) => unknown,
) => Operator<T, T> = notImplemented;
