import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { AnyOp, Deps, ErrorOf, KeyValueStore, Op, ValueOf } from '@better-effect/core';

/**
 * How `limiter` counts calls: a token bucket, or the fixed window that code migrated from Effect uses.
 * @see https://better-effect.dev/api/schedule/LimiterAlgorithm
 */
export type LimiterAlgorithm = 'token-bucket' | 'fixed-window';

/**
 * The `algorithm` of `limiter` when none is given: a bucket that refills all the time.
 * @see https://better-effect.dev/api/schedule/DEFAULT_LIMITER_ALGORITHM
 */
export const DEFAULT_LIMITER_ALGORITHM = 'token-bucket';

/**
 * The `wait` of `limiter` when none is given: a call over the limit fails at once.
 * @see https://better-effect.dev/api/schedule/DEFAULT_LIMITER_WAIT
 */
export const DEFAULT_LIMITER_WAIT = false;

interface LimiterBase {
  readonly limit: number;
  readonly window: number;
  readonly algorithm?: LimiterAlgorithm;
  readonly wait?: boolean;
}

/**
 * The options of `limiter`: how many calls run in a window of milliseconds, and the store and key of a shared budget.
 * @see https://better-effect.dev/api/schedule/LimiterOptions
 */
export type LimiterOptions = LimiterBase &
  (
    | { readonly store?: undefined; readonly key?: undefined }
    | { readonly store: KeyValueStore<string>; readonly key: string }
  );

/**
 * The failure of a call over the limit: `retryAfter` is the time in milliseconds until the next call can run.
 * @see https://better-effect.dev/api/schedule/RateLimitExceeded
 */
export class RateLimitExceeded extends NamedError('RateLimitExceeded')<{
  readonly key?: string;
  readonly retryAfter: number;
  readonly limit: number;
  readonly remaining: number;
}> {}

/**
 * Limits how often an op runs: a call over the limit fails with `RateLimitExceeded`, or waits when `wait` is true.
 * @see https://better-effect.dev/api/schedule/limiter
 */
export const limiter: (
  options: LimiterOptions,
) => <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | RateLimitExceeded, Deps<O>> =
  notImplemented;
