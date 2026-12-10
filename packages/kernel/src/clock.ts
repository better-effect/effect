/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
import type { Clock, SleepOptions } from './types.ts';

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

async function sleepOn(ms: number, options?: SleepOptions): Promise<void> {
  const signal = options?.signal ?? undefined;
  return ms > HOST_TIMER_LIMIT ? sleepLong(ms, signal) : sleepOnce(ms, signal);
}

export const DEFAULT_CLOCK: Clock = Object.freeze({
  now: () => Date.now(),
  sleep: sleepOn,
  monotonic: monotonicReading,
});
