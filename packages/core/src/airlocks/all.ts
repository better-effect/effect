import { err, unwrap } from '@better-effect/kernel';

export const INVALID_CONCURRENCY_MESSAGE =
  "concurrency must be 'unbounded' or a positive safe integer";

export function refuseInvalidConcurrency(): never {
  return unwrap<never, RangeError>(err(new RangeError(INVALID_CONCURRENCY_MESSAGE)));
}
