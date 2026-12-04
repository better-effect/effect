// shield: lets an op finish although the caller aborted, then ends the caller aborted.
import { NEVER_ABORTED_SIGNAL } from '@better-effect/kernel';
import { rethrowDefect } from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { Op, RunContext } from '@better-effect/kernel';

export function shield<A, E, R>(target: Op<A, E, R>): NoInfer<Op<A, E, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<A, E>> => {
    const caller = ctx?.signal;
    caller?.throwIfAborted();
    let result: OpResult<A, E>;
    try {
      result = await invoke(target, deps, { ...ctx, signal: NEVER_ABORTED_SIGNAL });
    } catch (thrown) {
      rethrowDefect(ctx, thrown);
    }
    caller?.throwIfAborted();
    return result;
  };
}
