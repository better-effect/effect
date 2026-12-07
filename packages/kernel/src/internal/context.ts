// Internal run-context helpers: default clock, default random, defaults resolution, abort linking.
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import type { Clock, RunContext, SleepOptions } from '../types.ts';

export const NEVER_ABORTED_SIGNAL: AbortSignal = new AbortController().signal;

function abortReason(signal: AbortSignal): unknown {
  return signal.reason;
}

/** The longest delay of one host timer, in milliseconds. The host ends a longer one after about 1 ms. */
export const HOST_TIMER_LIMIT = 2_147_483_647;

/** What is left of a wait of `ms` after `elapsed` ms, in whole milliseconds: `ms` rounded up less `elapsed` rounded down. */
export function restOfWait(ms: number, elapsed: number): bigint {
  // Counted in bigint: near the largest numbers a subtraction of the limit changes nothing.
  return BigInt(Math.ceil(ms)) - BigInt(Math.floor(elapsed));
}

function monotonicReading(): number {
  return performance.now();
}

// One host timer; `ms` goes to it as given.
async function sleepOnce(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(abortReason(signal));
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(signal === undefined ? undefined : abortReason(signal));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

// A wait above the limit: one timer after the other until the monotonic reading reaches its end, so a late timer adds no wait.
async function sleepLong(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (ms === Infinity) {
    // No end to reach: only the abort, which rejects the live timer, leaves this loop.
    for (;;) await sleepOnce(HOST_TIMER_LIMIT, signal);
  }
  const start = monotonicReading();
  const limit = BigInt(HOST_TIMER_LIMIT);
  for (let rest = restOfWait(ms, 0); rest > 0n; rest = restOfWait(ms, monotonicReading() - start)) {
    await sleepOnce(rest > limit ? HOST_TIMER_LIMIT : Number(rest), signal);
  }
}

// Not `async`: a wait within the limit hands on the timer's own promise and reads no clock.
async function sleepOn(ms: number, options?: SleepOptions): Promise<void> {
  const signal = options?.signal ?? undefined;
  return ms > HOST_TIMER_LIMIT ? sleepLong(ms, signal) : sleepOnce(ms, signal);
}

export const REAL_CLOCK: Clock = {
  now: () => Date.now(),
  sleep: sleepOn,
  monotonic: monotonicReading,
};

export const DEFAULT_RANDOM = (): number => Math.random();

export interface ResolvedContext extends RunContext {
  readonly signal: AbortSignal;
  readonly clock: Clock;
  readonly random: () => number;
  readonly attempt: number;
}

function wholeAttempt(ctx: RunContext | undefined): number {
  const attempt = ctx?.attempt ?? 1;
  if (!Number.isInteger(attempt) || attempt < 1) {
    throw new RangeError('attempt must be a whole number of 1 or more');
  }
  return attempt;
}

export function resolveContext(ctx?: RunContext): ResolvedContext {
  return {
    ...ctx,
    signal: ctx?.signal ?? NEVER_ABORTED_SIGNAL,
    clock: ctx?.clock ?? REAL_CLOCK,
    random: ctx?.random ?? DEFAULT_RANDOM,
    attempt: wholeAttempt(ctx),
  };
}

// A duration (a timeout limit, a release deadline) is 0 or more milliseconds; Infinity is allowed, NaN is not.
export function checkMs(ms: number, message: string): void {
  if (Number.isNaN(ms) || ms < 0) {
    throw new RangeError(message);
  }
}

export function monotonicNow(clock: Clock): number {
  return clock.monotonic === undefined ? clock.now() : clock.monotonic();
}

// Read through a function so the state is re-read after the awaits (it may have changed meanwhile).
export function isAborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

export function linkAbort(parent: AbortSignal | undefined, child: AbortController): () => void {
  if (parent === undefined) {
    return () => undefined;
  }
  if (parent.aborted) {
    child.abort(parent.reason);
    return () => undefined;
  }
  const onAbort = (): void => {
    child.abort(parent.reason);
  };
  parent.addEventListener('abort', onAbort, { once: true });
  return () => {
    parent.removeEventListener('abort', onAbort);
  };
}
