import { err, unwrap } from '@better-effect/kernel';

export const EMPTY_RACE_MESSAGE = 'race and any need at least one op';

export function refuseEmptyRace(): never {
  return unwrap<never, RangeError>(err(new RangeError(EMPTY_RACE_MESSAGE)));
}
