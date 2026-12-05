import { err, unwrap } from '@better-effect/core';

export const INVALID_TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';
export const INVALID_DELAY_MESSAGE = 'retry needs a delay of 0 or more whole milliseconds';
export const INVALID_POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

export function refuseTimes(): never {
  return unwrap<never, RangeError>(err(new RangeError(INVALID_TIMES_MESSAGE)));
}

export function refuseDelay(): never {
  return unwrap<never, RangeError>(err(new RangeError(INVALID_DELAY_MESSAGE)));
}

export function refusePolicyResult(): never {
  return unwrap<never, RangeError>(err(new RangeError(INVALID_POLICY_RESULT_MESSAGE)));
}
