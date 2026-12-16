import { airlock } from '../../src/airlock.ts';
import type { Op } from '../../src/types.ts';

export function classifiedWithoutRetry<Value, Failure>(
  classify: (thrown: unknown) => Failure,
  call: (signal: AbortSignal) => PromiseLike<Value> | Value,
): Op<Value, Failure> {
  return airlock({ classify, times: 0 })(call);
}
