import { op, run } from '@better-effect/core';
import type { Op, OpContext, Result, RunContext } from '@better-effect/core';
import { throwNow } from '../../../kernel/test/support/ops.ts';

export { deferred } from '../../../kernel/test/support/deferred.ts';
export type { Deferred } from '../../../kernel/test/support/deferred.ts';
export { flush, throwNow, untilAborted } from '../../../kernel/test/support/ops.ts';

export async function call<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<Result<A, E>> {
  return await run(target, {}, ctx);
}

export type Step<A, E> =
  | { readonly kind: 'ok'; readonly value: A; readonly wait?: number }
  | { readonly kind: 'fail'; readonly error: E; readonly wait?: number }
  | { readonly kind: 'throw'; readonly thrown: unknown; readonly wait?: number };

export function succeed<A>(value: A, wait?: number): Step<A, never> {
  return wait === undefined ? { kind: 'ok', value } : { kind: 'ok', value, wait };
}
export function failWith<E>(error: E, wait?: number): Step<never, E> {
  return wait === undefined ? { kind: 'fail', error } : { kind: 'fail', error, wait };
}
export function blow(thrown: unknown, wait?: number): Step<never, never> {
  return wait === undefined ? { kind: 'throw', thrown } : { kind: 'throw', thrown, wait };
}

export interface Loader<K, A, E> {
  readonly factory: (key: K) => Op<A, E>;
  readonly loads: K[];
}

export function loader<K, A, E>(plan: (key: K, load: number) => Step<A, E>): Loader<K, A, E> {
  const loads: K[] = [];
  const factory = (key: K): Op<A, E> =>
    op<{ errors: E }>('factory')(async (ctx: OpContext<E, object>): Promise<A> => {
      loads.push(key);
      const step = plan(key, loads.length);
      if (step.wait !== undefined && step.wait > 0) {
        await ctx.sleep(step.wait, { signal: ctx.signal });
      }
      if (step.kind === 'throw') return throwNow(step.thrown);
      if (step.kind === 'fail') return ctx.fail(step.error);
      return step.value;
    });
  return { factory, loads };
}

export function always<A, E>(step: Step<A, E>): () => Step<A, E> {
  return () => step;
}
