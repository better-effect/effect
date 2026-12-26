import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { AnyOp, Deps, ErrorOf, KeyValueStore, Op, ValueOf } from '@better-effect/core';
import type { BreakerRecord } from './breaker-record.ts';

/**
 * The options of `breaker`: when it opens, how long it stays open, how many trials close it and where its state lives.
 * @see https://better-effect.dev/api/schedule/BreakerOptions
 */
export type BreakerOptions = {
  readonly failureThreshold?: number;
  readonly open?: number;
  readonly halfOpenTrials?: number;
} & (
  | { readonly store?: undefined; readonly key?: undefined }
  | { readonly store: KeyValueStore<BreakerRecord>; readonly key: string }
);

/**
 * The options that `breaker` uses when you leave them out: 5 failures, 30 seconds open and 1 trial.
 * @see https://better-effect.dev/api/schedule/BREAKER_DEFAULTS
 */
export const BREAKER_DEFAULTS = Object.freeze({
  failureThreshold: 5,
  open: 30_000,
  halfOpenTrials: 1,
} as const);

/**
 * The failure of a call that an open `breaker` rejects: `retryAfter` is the time to wait in milliseconds.
 * @see https://better-effect.dev/api/schedule/CircuitOpen
 */
export class CircuitOpen extends NamedError('CircuitOpen')<{
  readonly retryAfter: number;
  readonly key?: string;
  readonly message?: string;
}> {}

/**
 * Stops calls to an op that keeps failing, and lets a trial call find out when it works again.
 * @see https://better-effect.dev/api/schedule/breaker
 */
export const breaker: (
  options?: BreakerOptions,
) => <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | CircuitOpen, Deps<O>> =
  notImplemented;
