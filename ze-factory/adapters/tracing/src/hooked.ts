import type { Op, RunHook } from '@better-effect/kernel';

export function hooked<A, E>(work: Op<A, E>, runHook: RunHook): Op<A, E> {
  return async (deps, ctx) => work(deps, { ...ctx, runHook });
}
