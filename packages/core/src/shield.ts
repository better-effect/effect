// shield: lets an op finish although the caller aborted, then ends the caller aborted.
import { NEVER_ABORTED_SIGNAL } from './internal/context.ts';
import { rethrowDefect } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import type { OpResult } from './result.ts';
import type { Op, RunContext } from './types.ts';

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
