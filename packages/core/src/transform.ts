// transform: map, mapError, tap and orElse over ops.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub: parameters are used by the implementation */
import type { Op, ReturnedDeps, ReturnedError, ReturnedValue } from './types.ts';

export function map<A, E, R, B>(_op: Op<A, E, R>, _f: (value: A) => B): Op<B, E, R> {
  throw new Error('not implemented');
}

export function mapError<A, E, R, E2>(_op: Op<A, E, R>, _f: (error: E) => E2): Op<A, E2, R> {
  throw new Error('not implemented');
}

export function tap<A, E, R>(_op: Op<A, E, R>, _f: (value: A) => unknown): Op<A, E, R> {
  throw new Error('not implemented');
}

export function orElse<A, E, R, X>(
  _op: Op<A, E, R>,
  _handler: (error: E) => X,
): Op<A | ReturnedValue<X>, ReturnedError<X>, R & ReturnedDeps<X>> {
  throw new Error('not implemented');
}
