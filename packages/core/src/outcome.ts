/* eslint-disable @typescript-eslint/no-unused-vars -- stub: parameters are used once the body exists */
// outcome: settle classifies how an op ended (ok, failure, defect, aborted); asResult folds only the typed ending into a Result.
import type { Result } from './result.ts';
import type { Op, Outcome } from './types.ts';

const NOT_IMPLEMENTED = 'not implemented';

export function settle<A, E, R>(_op: Op<A, E, R>): Op<Outcome<A, E>, never, R> {
  throw new Error(NOT_IMPLEMENTED);
}

export function asResult<A, E, R>(_op: Op<A, E, R>): Op<Result<A, E>, never, R> {
  throw new Error(NOT_IMPLEMENTED);
}
