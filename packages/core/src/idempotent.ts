import { unreachable } from '@better-effect/kernel';
import type { Op, RunContext } from '@better-effect/kernel';

export interface Idempotent {
  readonly idempotent: true;
}

function isMarked<A, E, R>(candidate: Op<A, E, R>): candidate is Op<A, E, R> & Idempotent {
  return Reflect.get(candidate, 'idempotent') === true;
}

export function idempotent<A, E, R>(op: Op<A, E, R>): Op<A, E, R> & Idempotent {
  const marked = async (deps: R, ctx?: RunContext): ReturnType<Op<A, E, R>> => op(deps, ctx);
  Object.defineProperties(marked, {
    name: { value: op.name },
    idempotent: { value: true },
  });
  return isMarked(marked) ? marked : unreachable('idempotent: the mark was not applied');
}
