import { invoke } from '@better-effect/kernel/internal';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type {
  AnyOp,
  Op,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunContext,
  RunnableOp,
} from '@better-effect/kernel';

function checkAbort(ctx: RunContext | undefined): void {
  ctx?.signal?.throwIfAborted();
}

/**
 * Changes the success value of an op with a function and passes a failure through.
 * @see https://better-effect.dev/api/core/map
 */
export function map<A, E, R, B>(op: Op<A, E, R>, f: (value: A) => B): NoInfer<Op<B, E, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<B, E>> => {
    const r = await invoke(op, deps, ctx);
    if (r.kind !== 'ok') {
      return r;
    }
    checkAbort(ctx);
    return ok(f(r.value));
  };
}

/**
 * Changes the error of a failed op with a function and passes a success through.
 * @see https://better-effect.dev/api/core/mapError
 */
export function mapError<A, E, R, E2>(op: Op<A, E, R>, f: (error: E) => E2): NoInfer<Op<A, E2, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<A, E2>> => {
    const r = await invoke(op, deps, ctx);
    if (r.kind === 'ok') {
      return r;
    }
    checkAbort(ctx);
    return err(f(r.error));
  };
}

/**
 * Runs a function on the success value of an op and keeps the result of the op.
 * @see https://better-effect.dev/api/core/tap
 */
export function tap<A, E, R>(op: Op<A, E, R>, f: (value: A) => unknown): NoInfer<Op<A, E, R>> {
  return async (deps: R, ctx?: RunContext): Promise<OpResult<A, E>> => {
    const r = await invoke(op, deps, ctx);
    if (r.kind === 'ok') {
      checkAbort(ctx);
      await f(r.value);
    }
    return r;
  };
}

/**
 * Runs the op that the handler returns when the first op fails.
 * @see https://better-effect.dev/api/core/orElse
 */
export function orElse<A, E, R, X extends AnyOp>(
  op: Op<A, E, R>,
  handler: (error: E) => X,
): NoInfer<Op<A | ReturnedValue<X>, ReturnedError<X>, R & ReturnedDeps<X>>>;
export function orElse(op: RunnableOp, handler: (error: unknown) => RunnableOp): RunnableOp {
  return async (deps: unknown, ctx?: RunContext): Promise<OpResult<unknown, unknown>> => {
    const r = await invoke(op, deps, ctx);
    if (r.kind === 'ok') {
      return r;
    }
    checkAbort(ctx);
    return invoke(handler(r.error), deps, ctx);
  };
}
