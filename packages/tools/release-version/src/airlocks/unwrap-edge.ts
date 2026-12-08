import { unwrap } from '@better-effect/kernel';
import type { Result } from '@better-effect/kernel';

export function valueOrThrow<A, E>(result: Result<A, E>): A {
  return unwrap(result);
}
