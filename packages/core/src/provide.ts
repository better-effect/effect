import { invoke } from '@better-effect/kernel/internal';
import type { OpResult } from '@better-effect/kernel';
import type { Op, RunContext, RunnableOp } from '@better-effect/kernel';

/**
 * Supplies some or all dependencies of an op, so that its callers no longer pass them.
 * @see https://better-effect.dev/api/core/provide
 */
export function provide<A, E, R, P extends Partial<R>>(
  op: Op<A, E, R>,
  deps: P,
): NoInfer<Op<A, E, Omit<R, keyof P>>>;
export function provide(op: RunnableOp, deps: object): Op<unknown, unknown, object> {
  return async (outer: object, ctx?: RunContext): Promise<OpResult<unknown, unknown>> => {
    ctx?.signal?.throwIfAborted();
    return invoke(op, { ...outer, ...deps }, ctx);
  };
}
