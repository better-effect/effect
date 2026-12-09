import { unwrap } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export function valueOrRaise<A, E>(result: Result<A, E>): A {
  return unwrap(result);
}
