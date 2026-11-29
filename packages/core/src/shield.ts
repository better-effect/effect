/* eslint-disable @typescript-eslint/no-unused-vars -- stub: the parameter is part of the final signature */
// shield: lets an op finish although the caller aborted, then ends the caller aborted.
import type { Op } from './types.ts';

export function shield<A, E, R>(_target: Op<A, E, R>): Op<A, E, R> {
  throw new Error('not implemented');
}
