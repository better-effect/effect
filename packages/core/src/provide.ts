// provide: supplies some deps to an op for exactly as long as it runs; the nearest provider wins.
import { invoke } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type { Op, RunContext } from '@better-effect/kernel';

export function provide<A, E, R, P extends Partial<R>>(
  op: Op<A, E, R>,
  deps: P,
): NoInfer<Op<A, E, Omit<R, keyof P>>> {
  return async (outer: Omit<R, keyof P>, ctx?: RunContext): Promise<OpResult<A, E>> => {
    // The inner op may ignore the signal, so the check happens here before it starts.
    ctx?.signal?.throwIfAborted();
    const merged = { ...outer, ...deps } as R;
    return invoke(op, merged, ctx);
  };
}
