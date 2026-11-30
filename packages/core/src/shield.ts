// shield: lets an op finish although the caller aborted, then ends the caller aborted.
import { NEVER_ABORTED_SIGNAL } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { invoke } from './internal/invoke.ts';
import type { OpResult } from './result.ts';
import type { Op, RunContext } from './types.ts';

// Read through a function so the state is re-read after the awaited run (it may have changed meanwhile).
function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export function shield<A, E, R>(target: Op<A, E, R>): NoInfer<Op<A, E, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<A, E>> => {
    const caller = ctx?.signal;
    if (isAborted(caller)) {
      throw caller?.reason;
    }
    let result: OpResult<A, E>;
    try {
      result = await invoke(target, deps, { ...ctx, signal: NEVER_ABORTED_SIGNAL });
    } catch (thrown) {
      if (isAborted(caller)) {
        reportEnding(ctx, { kind: 'defect', value: thrown, errors: [caller?.reason] });
      }
      throw thrown;
    }
    if (isAborted(caller)) {
      throw caller?.reason;
    }
    return result;
  };
}
