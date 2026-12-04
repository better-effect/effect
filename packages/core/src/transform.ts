// transform: map, mapError, tap and orElse over ops.
import { runReturned } from '@better-effect/kernel';
import { invoke } from '@better-effect/kernel';
import { err, ok } from '@better-effect/kernel';
import type { OpResult } from '@better-effect/kernel';
import type {
  Op,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunContext,
} from '@better-effect/kernel';

// Runs before every user callback so an aborted run never reaches one.
function checkAbort(ctx: RunContext | undefined): void {
  ctx?.signal?.throwIfAborted();
}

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

export function orElse<A, E, R, X>(
  op: Op<A, E, R>,
  handler: (error: E) => X,
): NoInfer<Op<A | ReturnedValue<X>, ReturnedError<X>, R & ReturnedDeps<X>>> {
  return async (
    deps: R & ReturnedDeps<X>,
    ctx?: RunContext,
  ): Promise<OpResult<A | ReturnedValue<X>, ReturnedError<X>>> => {
    const r = await invoke(op, deps, ctx);
    if (r.kind === 'ok') {
      return r;
    }
    checkAbort(ctx);
    return (await runReturned(handler(r.error), deps, ctx)) as OpResult<
      A | ReturnedValue<X>,
      ReturnedError<X>
    >;
  };
}
