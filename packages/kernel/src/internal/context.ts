/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import { panic } from '../panic.ts';
import type { Clock, RunContext, SleepOptions } from '../types.ts';

export const NEVER_ABORTED_SIGNAL: AbortSignal = new AbortController().signal;

function abortReason(signal: AbortSignal): unknown {
  return signal.reason;
}

/**
 * The longest delay of one host timer in milliseconds; the host ends a longer one after about 1 ms.
 * @internal
 * @see https://github.com/better-effect/effect/issues/2330
 */
export const HOST_TIMER_LIMIT = 2_147_483_647;

/**
 * What is left of a wait of `ms` after `elapsed` ms, in whole milliseconds: `ms` rounded up less `elapsed` rounded down.
 * @internal
 * @see https://github.com/better-effect/effect/issues/2330
 */
export function restOfWait(ms: number, elapsed: number): bigint {
  const wholeMs = BigInt(Math.ceil(ms));
  const wholeElapsed = BigInt(Math.floor(elapsed));
  return wholeMs - wholeElapsed;
}

function monotonicReading(): number {
  return performance.now();
}

// eslint-disable-next-line @typescript-eslint/promise-function-async -- returns the host timer's own promise, one timer and no await; #1937 converts it
function sleepOnce(ms: number, signal: AbortSignal | undefined): Promise<void> {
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

async function sleepLong(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (ms === Infinity) {
    for (;;) await sleepOnce(HOST_TIMER_LIMIT, signal);
  }
  const start = monotonicReading();
  const limit = BigInt(HOST_TIMER_LIMIT);
  for (let rest = restOfWait(ms, 0); rest > 0n; rest = restOfWait(ms, monotonicReading() - start)) {
    await sleepOnce(rest > limit ? HOST_TIMER_LIMIT : Number(rest), signal);
  }
}

// eslint-disable-next-line @typescript-eslint/promise-function-async -- a wait within the limit hands on the timer's own promise and reads no clock; #1937 converts it
function sleepOn(ms: number, options?: SleepOptions): Promise<void> {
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
    return panic(new RangeError('attempt must be a whole number of 1 or more'));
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

export function checkMs(ms: number, message: string): void {
  if (Number.isNaN(ms) || ms < 0) {
    return panic(new RangeError(message));
  }
}

export function monotonicNow(clock: Clock): number {
  return clock.monotonic === undefined ? clock.now() : clock.monotonic();
}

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
