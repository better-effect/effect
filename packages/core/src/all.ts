/* eslint-disable @typescript-eslint/no-unused-vars -- stub: the parameters are part of the final signatures */
// all / allSettled: run several ops together, results in the input's shape and order.
import type { Result } from './result.ts';
import type {
  AllOptions,
  DepsOfAll,
  ErrorOf,
  MemberOf,
  Op,
  OpCollection,
  ResultsOf,
  ValuesOf,
} from './types.ts';

export function all<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): Op<ValuesOf<T>, ErrorOf<MemberOf<T>>, DepsOfAll<T>>;
export function all<A, E, R>(ops: Iterable<Op<A, E, R>>, options?: AllOptions): Op<A[], E, R>;
export function all(_ops: unknown, _options?: AllOptions): Op<unknown, unknown, never> {
  throw new Error('not implemented');
}

export function allSettled<const T extends OpCollection>(
  ops: T,
  options?: AllOptions,
): Op<ResultsOf<T>, never, DepsOfAll<T>>;
export function allSettled<A, E, R>(
  ops: Iterable<Op<A, E, R>>,
  options?: AllOptions,
): Op<Result<A, E>[], never, R>;
export function allSettled(_ops: unknown, _options?: AllOptions): Op<unknown, never, never> {
  throw new Error('not implemented');
}
