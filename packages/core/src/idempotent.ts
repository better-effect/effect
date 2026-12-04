// idempotent: a marker for ops that are safe to repeat. Nothing checks it at run time; types read it.
import type { Op, RunContext } from '@better-effect/kernel';

export interface Idempotent {
  readonly idempotent: true;
}

export function idempotent<A, E, R>(op: Op<A, E, R>): Op<A, E, R> & Idempotent {
  const marked = (deps: R, ctx?: RunContext): ReturnType<Op<A, E, R>> => op(deps, ctx);
  return Object.defineProperties(marked, {
    name: { value: op.name },
    idempotent: { value: true },
  }) as Op<A, E, R> & Idempotent;
}
