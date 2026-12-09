import { ok } from './result.ts';
import type { Ok } from './result.ts';

export function settleSync<A>(
  call: () => A,
): Ok<A> | { readonly kind: 'defect'; readonly defect: unknown } {
  try {
    return ok(call());
  } catch (thrown) {
    return { kind: 'defect', defect: thrown };
  }
}
