import { invoke } from '@better-effect/kernel/internal';
import type { OpResult } from '@better-effect/kernel';
import type { Op, RunContext } from '@better-effect/kernel';

export function provide<A, E, R, P extends Partial<R>>(
  op: Op<A, E, R>,
  deps: P,
): NoInfer<Op<A, E, Omit<R, keyof P>>>;
export function provide(
  op: Op<unknown, unknown, unknown>,
  deps: object,
): Op<unknown, unknown, object> {
  return async (outer: object, ctx?: RunContext): Promise<OpResult<unknown, unknown>> => {
    ctx?.signal?.throwIfAborted();
    return invoke(op, { ...outer, ...deps }, ctx);
  };
}
