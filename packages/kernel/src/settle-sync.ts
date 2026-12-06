import type { Result } from './result.ts';

export function settleSync<A>(call: () => A): Result<A, never> {
  return { kind: 'aborted', reason: call };
}
