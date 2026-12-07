// Shared fixtures for the memo spec: loaders that count their runs, gates and turn flushing.
// Test code only; frozen once committed.
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons are arbitrary values by design */
import { op, run } from '@better-effect/core';
import type { Op, OpContext, Result, RunContext } from '@better-effect/core';

/** Lets promise continuations and queued macrotasks run. */
export async function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Throws from a call so a callback can throw without a throw statement. */
export function throwNow(thrown: unknown): never {
  throw thrown;
}

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Rejects with the signal's reason as soon as it fires. */
export async function untilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_resolve, reject) => {
    const stop = (): void => {
      reject(signal.reason);
    };
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
  });
}

/** Runs an op that needs no deps. */
export async function call<A, E>(target: Op<A, E>, ctx?: RunContext): Promise<Result<A, E>> {
  return run(target, {}, ctx);
}

/** How one load ends. `wait` sleeps on the run clock first (skipped when 0 or absent). */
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
  /** Keys of the loads that have started, in order. */
  readonly loads: K[];
}

/** A factory whose n-th load overall (1-based) ends as `plan(key, n)` says. */
export function loader<K, A, E>(plan: (key: K, load: number) => Step<A, E>): Loader<K, A, E> {
  const loads: K[] = [];
  const factory = (key: K): Op<A, E> =>
    op<{ errors: E }>('factory')(async (ctx: OpContext<E, object>): Promise<A> => {
      loads.push(key);
      const step = plan(key, loads.length);
      if (step.wait !== undefined && step.wait > 0) await ctx.sleep(step.wait);
      if (step.kind === 'throw') return throwNow(step.thrown);
      if (step.kind === 'fail') return ctx.fail(step.error);
      return step.value;
    });
  return { factory, loads };
}

/** Plan that always ends the same way. */
export function always<A, E>(step: Step<A, E>): () => Step<A, E> {
  return () => step;
}
