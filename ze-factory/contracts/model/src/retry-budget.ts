import { orElse } from '@better-effect/core';
import { op } from '@better-effect/kernel';
import type { Op } from '@better-effect/kernel';
import { retry } from '@better-effect/schedule';
import type { TrackerError } from './errors.ts';
import type { RetryBudget } from './model.ts';

export const WAIT_BASE_MS = 1000;

export interface BudgetInput {
  readonly budgets: RetryBudget;
  readonly wait: (failure: TrackerError, attempt: number) => number;
}

export const TRACKER_WAIT_MS = 2000;
export const TRACKER_WAIT_FACTOR = 5;

export function trackerWaitMs(failure: TrackerError, attempt: number, ceilingMs: number): number {
  const named = failure.retryAfterMs;
  if (named !== undefined && named > 0) return Math.min(named, ceilingMs);
  const step = TRACKER_WAIT_MS * TRACKER_WAIT_FACTOR ** (Math.max(attempt, 1) - 1);
  return Math.min(step, ceilingMs);
}

export const DEFAULT_WAIT = Object.freeze(
  (_failure: TrackerError, attempt: number): number => WAIT_BASE_MS * 2 ** (attempt - 1),
);

function attemptOf<A>(make: () => Op<A, TrackerError>): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('budget-attempt')(async (ctx) => ctx.use(make()));
}

function failing(failure: TrackerError): Op<never, TrackerError> {
  return op<{ errors: TrackerError }>('keep-failure')(async (ctx) => {
    await Promise.resolve();
    return ctx.fail(failure);
  });
}

export function withBudget<A>(
  make: () => Op<A, TrackerError>,
  input: BudgetInput,
): Op<A, TrackerError> {
  return retry(attemptOf(make), {
    retryOnError: (failure) => failure.refused === undefined && input.budgets[failure.class] > 1,
    policy: (info) =>
      info.error !== undefined && info.attempt < input.budgets[info.error.class]
        ? input.wait(info.error, info.attempt)
        : undefined,
  });
}

function readBackOf<A>(
  failure: TrackerError,
  readBack: () => Op<A | undefined, TrackerError>,
): Op<A, TrackerError> {
  return op<{ errors: TrackerError }>('read-back')(async (ctx) => {
    const found = await ctx.use(
      orElse(readBack(), () => op('read-back-failed')(async () => Promise.resolve(undefined))),
    );
    return found === undefined ? ctx.fail(failure) : found;
  });
}

export function writeOrFound<A>(
  write: () => Op<A, TrackerError>,
  readBack: () => Op<A | undefined, TrackerError>,
): Op<A, TrackerError> {
  return orElse(write(), (failure) =>
    failure.class === 'ambiguous-write' ? readBackOf(failure, readBack) : failing(failure),
  );
}

export function withReadBack<A>(
  write: () => Op<A, TrackerError>,
  readBack: () => Op<A | undefined, TrackerError>,
  input: BudgetInput,
): Op<A, TrackerError> {
  return withBudget(() => writeOrFound(write, readBack), input);
}
