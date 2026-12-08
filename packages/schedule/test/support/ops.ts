// Shared fixtures for the retry spec: scripted ops, turn flushing and clock driving.
// Test code only; frozen once committed.
import { op } from '@better-effect/core';
import type { Op, OpContext } from '@better-effect/core';

/** Lets promise continuations and queued macrotasks run. */
export function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Throws from a call so a callback can throw without a throw statement. */
export function throwNow(thrown: unknown): never {
  throw thrown;
}

/** One planned ending of an attempt. `wait` makes the attempt sleep on the run clock first. */
export type Step<A, E> =
  | { readonly kind: 'ok'; readonly value: A; readonly wait?: number }
  | { readonly kind: 'fail'; readonly error: E; readonly wait?: number }
  | { readonly kind: 'throw'; readonly thrown: unknown };

export function succeed<A>(value: A, wait?: number): Step<A, never> {
  return wait === undefined ? { kind: 'ok', value } : { kind: 'ok', value, wait };
}
export function failWith<E>(error: E, wait?: number): Step<never, E> {
  return wait === undefined ? { kind: 'fail', error } : { kind: 'fail', error, wait };
}
export function blow(thrown: unknown): Step<never, never> {
  return { kind: 'throw', thrown };
}

export interface Scripted<A, E> {
  readonly op: Op<A, E>;
  /** Number of attempts that have started. */
  runs(): number;
}

/** An op whose n-th attempt (1-based) ends as `plan(n)` says. */
export function scripted<A, E>(plan: (attempt: number) => Step<A, E>): Scripted<A, E> {
  let started = 0;
  const target = op<{ errors: E }>('target')(async (ctx: OpContext<E, object>): Promise<A> => {
    started += 1;
    const step = plan(started);
    if (step.kind === 'throw') return throwNow(step.thrown);
    if (step.wait !== undefined) await ctx.sleep(step.wait, { signal: ctx.signal });
    if (step.kind === 'fail') return ctx.fail(step.error);
    return step.value;
  });
  return { op: target, runs: () => started };
}

/** Plan that walks a list and repeats the last step when the list is used up. */
export function sequence<A, E>(steps: readonly Step<A, E>[]): (attempt: number) => Step<A, E> {
  return (attempt) => {
    const step = steps[Math.min(attempt, steps.length) - 1];
    if (step === undefined) throw new RangeError('sequence needs at least one step');
    return step;
  };
}

interface Mover {
  advance(ms: number): Promise<void>;
}

const DRIVE_LIMIT = 100_000;

/** Advances the clock by `step` until the work settles; fails instead of hanging. */
export async function driven<T>(clock: Mover, work: Promise<T>, step = 0): Promise<T> {
  const state = { done: false };
  void work.then(
    () => {
      state.done = true;
    },
    () => {
      state.done = true;
    },
  );
  for (let i = 0; i < DRIVE_LIMIT && !state.done; i += 1) {
    await clock.advance(step);
  }
  if (!state.done) throw new Error('work did not settle while the clock was driven');
  return work;
}
