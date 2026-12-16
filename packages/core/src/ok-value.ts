import type { OpResult } from '@better-effect/kernel';

export function okValue<A>(result: OpResult<A, never>): A {
  return result.kind === 'ok' ? result.value : result.error;
}
