import type { Clock, Op, Result } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import type { MemoKey } from './memo.ts';

/**
 * The most keys that one loader call of `batch` gets when `maxBatch` is not given.
 * @see https://better-effect.dev/api/cache/DEFAULT_MAX_BATCH
 */
export const DEFAULT_MAX_BATCH = Number.POSITIVE_INFINITY;

/**
 * The `window` of `batch` in ms when none is given: one macrotask turn.
 * @see https://better-effect.dev/api/cache/DEFAULT_BATCH_WINDOW
 */
export const DEFAULT_BATCH_WINDOW = 0;

/**
 * What a batch loader gets next to its keys: the shared signal, and the clock and random source of the first caller.
 * @see https://better-effect.dev/api/cache/BatchLoaderContext
 */
export interface BatchLoaderContext {
  readonly signal: AbortSignal;
  readonly clock?: Clock;
  readonly random?: () => number;
}

/**
 * What a batch loader returns: one result for each key in key order, or one result that wraps that array.
 * @see https://better-effect.dev/api/cache/BatchLoaderResult
 */
export type BatchLoaderResult<V, E> = readonly Result<V, E>[] | Result<readonly Result<V, E>[], E>;

/**
 * The function that loads the values of many keys in one call.
 * @see https://better-effect.dev/api/cache/BatchLoader
 */
export type BatchLoader<K, V, E> = (
  keys: readonly K[],
  context: BatchLoaderContext,
) => PromiseLike<BatchLoaderResult<V, E>>;

/**
 * The options of `batch`: how keys are compared, how many go into one call, and how long a window stays open.
 * @see https://better-effect.dev/api/cache/BatchOptions
 */
export interface BatchOptions<K> {
  readonly key?: (key: K) => MemoKey;
  readonly maxBatch?: number;
  readonly window?: number;
}

/**
 * Collects single-key calls into one loader call and keeps the abort signal and the typed failure of each caller.
 * @see https://better-effect.dev/api/cache/batch
 */
export function batch<K, V, E = never>(
  loader: BatchLoader<K, V, E>,
  options?: BatchOptions<K>,
): (key: K) => Op<V, E>;
export function batch(): never {
  return notImplemented();
}
