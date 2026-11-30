// run: the only runner; it never rejects and resolves an Outcome (ok, failure, defect or aborted).
import type { Op, Outcome, RunArgs } from './types.ts';

/* eslint-disable @typescript-eslint/no-unused-vars -- stub: the parameters are part of the final signature */
export function run<A, E, R>(_op: Op<A, E, R>, ..._args: RunArgs<R>): Promise<Outcome<A, E>> {
  throw new Error('not implemented');
}
