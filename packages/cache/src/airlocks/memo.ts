import { unwrap } from '@better-effect/core';
import type { Result } from '@better-effect/core';

export function endWith(ending: Result<never, never>): never {
  return unwrap(ending);
}
