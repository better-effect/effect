import { err, unwrap } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export const INVALID_INPUT_MESSAGE = 'wire: factories must be functions';

export function raise(thrown: unknown): never {
  return unwrap<never, never>({ kind: 'defect', defect: thrown });
}

export function valueOrRaise<A, E>(result: Result<A, E>): A {
  return unwrap(result);
}

export function refuseFactories(): never {
  return unwrap<never, TypeError>(err(new TypeError(INVALID_INPUT_MESSAGE)));
}
