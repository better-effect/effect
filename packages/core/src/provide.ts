// provide: supplies some deps to an op for exactly as long as it runs; the nearest provider wins.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub: parameters are used by the implementation */
import type { Op } from './types.ts';

export function provide<A, E, R, P extends Partial<R>>(
  _op: Op<A, E, R>,
  _deps: P,
): Op<A, E, Omit<R, keyof P>> {
  throw new Error('not implemented');
}
