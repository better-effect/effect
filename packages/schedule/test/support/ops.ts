import { op, unreachable } from '@better-effect/core';
import type { Op, OpContext } from '@better-effect/core';
import { flush, throwNow } from '../../../kernel/test/support/ops.ts';
import { observe } from '../../../kernel/test/support/probes.ts';

export { flush, throwNow };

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
    if (step.kind === 'throw') return throwNow(step.thrown);
    if (step.wait !== undefined) await ctx.sleep(step.wait, { signal: ctx.signal });
    if (step.kind === 'fail') return ctx.fail(step.error);
    return step.value;
  });
  return { op: target, runs: () => started };
}

export function sequence<A, E>(steps: readonly Step<A, E>[]): (attempt: number) => Step<A, E> {
  return (attempt) =>
    steps[Math.min(attempt, steps.length) - 1] ?? unreachable('sequence needs at least one step');
}

interface Mover {
  advance: (ms: number) => Promise<void>;
}

const DRIVE_LIMIT = 100_000;

export async function driven<T>(clock: Mover, work: Promise<T>, step = 0): Promise<T> {
  const seen = observe(work);
  for (let i = 0; i < DRIVE_LIMIT && seen().state === 'pending'; i += 1) {
    await clock.advance(step);
  }
  if (seen().state === 'pending') unreachable('work did not settle while the clock was driven');
  return work;
}
