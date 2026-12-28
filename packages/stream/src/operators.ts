import type { Operator } from './source.ts';
import { transform } from './transform.ts';

/**
 * Gives the awaited result of `project` for each element, one element at a time.
 * @see https://better-effect.dev/api/stream/map
 */
export function map<T, B>(
  project: (
    value: T,
    index: number,
    context: { readonly signal: AbortSignal },
  ) => B | PromiseLike<B>,
): Operator<T, B> {
  return (source) =>
    transform<T, B>(source, async (value, index, openSignal) => ({
      kind: 'yield',
      value: await project(value, index, { signal: openSignal() }),
    }));
}

type Predicate<T> = (value: T, index: number) => unknown;

/**
 * Keeps the elements for which `predicate` gives a truthy value.
 * @see https://better-effect.dev/api/stream/filter
 */
export function filter<T, S extends T>(
  predicate: (value: T, index: number) => value is S,
): Operator<T, S>;
/**
 * Keeps the elements for which `predicate` gives a truthy value.
 * @see https://better-effect.dev/api/stream/filter
 */
export function filter<T>(predicate: (value: T, index: number) => unknown): Operator<T, T>;
export function filter<T>(predicate: Predicate<T>): Operator<T, T> {
  return (source) =>
    transform<T, T>(source, async (value, index) => {
      const kept = Boolean(predicate(value, index));
      return Promise.resolve(kept ? { kind: 'yield', value } : { kind: 'skip' });
    });
}

/**
 * Awaits `effect` for each element and passes the element on unchanged.
 * @see https://better-effect.dev/api/stream/tap
 */
export function tap<T>(
  effect: (value: T, index: number, context: { readonly signal: AbortSignal }) => unknown,
): Operator<T, T> {
  return (source) =>
    transform<T, T>(source, async (value, index, openSignal) => {
      await effect(value, index, { signal: openSignal() });
      return { kind: 'yield', value };
    });
}
