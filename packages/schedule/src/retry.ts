// retry: re-runs an op by count, delay or policy. Red-spec stub: signatures only.
/* eslint-disable @typescript-eslint/no-unused-vars -- stub: signatures only until GREEN */
import type { Op, TagOf } from '@better-effect/core';

/** Decision record handed to a policy and to `onAttempt` after a typed failure. */
export interface RetryFailureInfo<E> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly random: () => number;
  readonly error: E;
}

/** Decision record for a `retryIf` decision on an ok value. */
export interface RetryValueInfo<A> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly random: () => number;
  readonly value: A;
}

export type RetryInfo<A, E> = RetryFailureInfo<E> | RetryValueInfo<A>;

/** Milliseconds to wait before the next attempt, or undefined to stop. */
export type Policy<A, E> = (info: RetryInfo<A, E>) => number | undefined;

export type RetryOnError<E> =
  | TagOf<E>
  | readonly TagOf<E>[]
  | ((error: E) => boolean | Promise<boolean>);

interface RetryBase<A, E> {
  readonly retryOnError?: RetryOnError<E>;
  readonly retryIf?: (value: A) => boolean | Promise<boolean>;
  readonly onAttempt?: (info: RetryInfo<A, E>) => void;
}

export type RetryOptions<A, E> = RetryBase<A, E> &
  (
    | { readonly times: number; readonly delay?: number; readonly policy?: Policy<A, E> }
    | { readonly times?: number; readonly delay?: number; readonly policy: Policy<A, E> }
  );

export function retry<A, E, R>(_op: Op<A, E, R>, _options: RetryOptions<A, E>): Op<A, E, R> {
  throw new Error('not implemented');
}
