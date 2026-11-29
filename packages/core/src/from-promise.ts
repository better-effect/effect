// fromPromise: lifts a promise-returning call into an op with a required error mapper.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub: parameters are used by the implementation */
import type { Op } from './types.ts';

export function fromPromise<A, E>(
  _f: (signal: AbortSignal) => PromiseLike<A> | A,
  _mapError: (cause: unknown) => E,
): Op<A, E> {
  throw new Error('not implemented');
}
