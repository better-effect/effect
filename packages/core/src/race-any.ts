/* eslint-disable @typescript-eslint/no-unused-vars -- stub: the parameters are part of the final signatures */
// race / any: first to settle, first to succeed; losers are aborted and awaited.
import type { AnyOp, DepsOfAll, ErrorOf, Op, ValueOf } from './types.ts';

export function race<const T extends readonly AnyOp[]>(
  ops: T,
): Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>;
export function race<A, E, R>(ops: Iterable<Op<A, E, R>>): Op<A, E, R>;
export function race(_ops: unknown): Op<unknown, unknown, never> {
  throw new Error('not implemented');
}

export function any<const T extends readonly AnyOp[]>(
  ops: T,
): Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>;
export function any<A, E, R>(ops: Iterable<Op<A, E, R>>): Op<A, E, R>;
export function any(_ops: unknown): Op<unknown, unknown, never> {
  throw new Error('not implemented');
}
