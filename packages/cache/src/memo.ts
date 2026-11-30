// memo: caches the outcome of an op factory per key. Red-spec stub: signatures only.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Op, Result } from '@better-effect/core';

/** Entries kept at most when `capacity` is not given; the least recently used one goes first. */
export const DEFAULT_MEMO_CAPACITY = 1000;

/** Concurrent callers of one key share one load unless `shareInFlight` says otherwise. */
export const DEFAULT_SHARE_IN_FLIGHT = true;

/** Key of a factory without arguments. */
export const DEFAULT_MEMO_KEY = '@better-effect/cache/default';

export interface MemoOptions<Args extends readonly unknown[], A, E> {
  readonly key?: (...args: Args) => string | number;
  /** Milliseconds to keep a completed result (0, negative or NaN: do not store). Default Infinity. */
  readonly ttl?: number | ((result: Result<A, E>, key: string | number) => number);
  readonly capacity?: number;
  readonly shareInFlight?: boolean;
}

/** A factory with arguments needs `key`; one without arguments does not. */
export type MemoRest<Args extends readonly unknown[], A, E> = [] extends Args
  ? [options?: MemoOptions<Args, A, E>]
  : [
      options: MemoOptions<Args, A, E> & {
        readonly key: (...args: Args) => string | number;
      },
    ];

export type Memoised<Args extends readonly unknown[], A, E, R> = (...args: Args) => Op<A, E, R>;

export function memo<Args extends readonly unknown[], A, E, R>(
  _factory: (...args: Args) => Op<A, E, R>,
  ..._rest: MemoRest<Args, A, E>
): Memoised<Args, A, E, R> {
  throw new Error('not implemented');
}
