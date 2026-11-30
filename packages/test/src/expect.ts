// expectOk / expectFailure: runner-neutral assertions over an Outcome. Stub: final signatures only (T-716 RED-SPEC).
import type { Outcome, TagOf } from '@better-effect/core';

/* eslint-disable @typescript-eslint/no-unused-vars -- stubs: the signatures are final, the bodies are GREEN's */
export function expectOk<A, E>(_outcome: Outcome<A, E>): A {
  throw new Error('not implemented');
}

export function expectFailure<A, E, T extends TagOf<E>>(
  _outcome: Outcome<A, E>,
  _tag: T,
): Extract<E, { readonly _tag: T }> {
  throw new Error('not implemented');
}
