// timeout: a deadline for an op; at the deadline the op is aborted and waited for, then the run ends with a typed Timeout failure or the fallback.
import type { Timeout } from './tagged.ts';
import type { Op, ReturnedDeps, ReturnedError, ReturnedValue, TimeoutOptions } from './types.ts';

export function timeout<A, E, R>(op: Op<A, E, R>, ms: number): Op<A, E | Timeout, R>;
export function timeout<A, E, R, X>(
  op: Op<A, E, R>,
  ms: number,
  options: TimeoutOptions<X>,
): Op<A | ReturnedValue<X>, E | ReturnedError<X>, R & ReturnedDeps<X>>;
export function timeout(): never {
  throw new Error('not implemented');
}
