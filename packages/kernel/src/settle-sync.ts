import { ok } from './result.ts';
import type { Result } from './result.ts';

export function settleSync<A>(call: () => A): Result<A, never> {
  try {
    return ok(call());
  } catch (thrown) {
    return { kind: 'defect', defect: thrown };
  }
}
