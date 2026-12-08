import { airlock } from '../../src/airlock.ts';
import type { Op } from '../../src/types.ts';

export function classifiedBy<Value, Failure>(
  classify: (thrown: unknown) => Failure,
  call: (signal: AbortSignal) => PromiseLike<Value> | Value,
): Op<Value, Failure> {
  return airlock({ classify })(call);
}
