// idempotent: a marker for ops that are safe to repeat.
import type { Op } from './types.ts';

export interface Idempotent {
  readonly idempotent: true;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- red stub
export function idempotent<A, E, R>(_op: Op<A, E, R>): Op<A, E, R> & Idempotent {
  throw new Error('not implemented');
}
