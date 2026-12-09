import { op, panic, yieldNow } from '@better-effect/core';
import type { Op, OpContext } from '@better-effect/core';

export async function flush(): Promise<void> {
  await yieldNow();
}

export function throwNow(thrown: unknown): never {
  return panic(thrown);
}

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
  runs: () => number;
}

export function scripted<A, E>(plan: (attempt: number) => Step<A, E>): Scripted<A, E> {
  let started = 0;
  const target = op<{ errors: E }>('target')(async (ctx: OpContext<E, object>): Promise<A> => {
    started += 1;
    const step = plan(started);
    if (step.kind === 'throw') return panic(step.thrown);
    if (step.wait !== undefined) await ctx.sleep(step.wait, { signal: ctx.signal });
    if (step.kind === 'fail') return ctx.fail(step.error);
    return step.value;
  });
  return { op: target, runs: () => started };
}

export function sequence<A, E>(steps: readonly Step<A, E>[]): (attempt: number) => Step<A, E> {
  return (attempt) => {
    const step = steps[Math.min(attempt, steps.length) - 1];
    if (step === undefined) return panic(new RangeError('sequence needs at least one step'));
    return step;
  };
}

interface Mover {
  advance: (ms: number) => Promise<void>;
}

const DRIVE_LIMIT = 100_000;

export async function driven<T>(clock: Mover, work: Promise<T>, step = 0): Promise<T> {
  const state = { done: false };
  async function watch(): Promise<void> {
    await Promise.allSettled([work]);
    state.done = true;
  }
  const watched = watch();
  for (let i = 0; i < DRIVE_LIMIT && !state.done; i += 1) {
    await clock.advance(step);
  }
  if (!state.done) return panic(new Error('work did not settle while the clock was driven'));
  await watched;
  return work;
}
