// retry: re-runs an op by count, delay or policy; waits go through the run's clock.
import { op } from '@better-effect/core';
import type {
  AnyOp,
  Deps,
  ErrorOf,
  Idempotent,
  Op,
  OpContext,
  Result,
  RunContext,
  TagOf,
  ValueOf,
} from '@better-effect/core';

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

/**
 * Compile-time guard of `retry` (DL-48). An op whose failures include `TimeoutLimitError` may still be
 * running on the other side, so it is only safe to run again when marked `idempotent(op)`.
 * Otherwise the call needs one more argument, `markTheOpIdempotent`, that no value can fill.
 * A failure type of `any` is not checked.
 */
export type RetrySafe<O> = 0 extends 1 & ErrorOf<O>
  ? []
  : [Extract<ErrorOf<O>, { readonly name: 'TimeoutLimitError' }>] extends [never]
    ? []
    : O extends Idempotent
      ? []
      : [markTheOpIdempotent: never];

export const INVALID_TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';
export const INVALID_DELAY_MESSAGE = 'retry needs a delay of 0 or more whole milliseconds';

// Reads the run's own sleep, clock and random source through core's context.
const environment = op('environment')(function environment(c) {
  return Promise.resolve(c);
});

function wholeNumber(n: number | undefined): boolean {
  return n === undefined || (Number.isInteger(n) && n >= 0);
}

function tagOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null
    ? (error as { name?: unknown }).name
    : undefined;
}

function wanted<E>(on: RetryOnError<E> | undefined, error: E): boolean | Promise<boolean> {
  if (on === undefined) return true;
  if (typeof on === 'function') return on(error);
  return (typeof on === 'string' ? [on] : on).includes(tagOf(error) as TagOf<E>);
}

// Integer milliseconds; a hint that is not a number of 0 or more is ignored.
function hint(error: unknown): number | undefined {
  const ms =
    typeof error === 'object' && error !== null
      ? (error as { retryAfter?: unknown }).retryAfter
      : undefined;
  return typeof ms === 'number' && ms >= 0 && Number.isFinite(ms) ? Math.ceil(ms) : undefined;
}

type Rc = OpContext<never, object>;
type Retriable<A, E> = Extract<Result<A, E>, { readonly kind: 'ok' | 'failure' }>;

function infoOf<A, E>(result: Retriable<A, E>, attempt: number, start: number, rc: Rc) {
  const base = { attempt, elapsed: rc.now() - start, random: () => rc.random() };
  const info: RetryInfo<A, E> =
    result.kind === 'ok' ? { ...base, value: result.value } : { ...base, error: result.error };
  return info;
}

// Milliseconds to sleep before the next attempt; undefined when the policy says to stop.
function waitOf<A, E>(
  result: Retriable<A, E>,
  info: RetryInfo<A, E>,
  { delay, policy }: RetryOptions<A, E>,
): number | undefined {
  const planned = policy === undefined ? delay : policy(info);
  if (planned === undefined) return policy === undefined ? 0 : undefined;
  const asked = result.kind === 'ok' ? undefined : hint(result.error);
  return asked ?? (planned > 0 ? Math.ceil(planned) : 0);
}

async function wantsAgain<A, E>(
  result: Retriable<A, E>,
  { retryIf, retryOnError }: RetryOptions<A, E>,
): Promise<boolean> {
  if (result.kind === 'ok') return retryIf !== undefined && (await retryIf(result.value));
  return wanted(retryOnError, result.error);
}

export function retry<O extends AnyOp>(
  target: O,
  options: RetryOptions<ValueOf<O>, ErrorOf<O>>,
  ..._idempotency: RetrySafe<O>
): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
export function retry<A, E, R>(target: Op<A, E, R>, options: RetryOptions<A, E>): Op<A, E, R> {
  const { times, delay, onAttempt } = options;
  if (!wholeNumber(times)) throw new RangeError(INVALID_TIMES_MESSAGE);
  if (!wholeNumber(delay)) throw new RangeError(INVALID_DELAY_MESSAGE);
  return async (deps: R, ctx?: RunContext) => {
    const seen = await environment({}, ctx);
    const rc = (seen as { value: Rc }).value;
    const start = rc.now();
    for (let attempt = 1; ; attempt += 1) {
      const result = await target(deps, { ...ctx, attempt });
      if (result.kind === 'defect' || result.kind === 'aborted') return result;
      if (!(await wantsAgain(result, options))) return result;
      if (times !== undefined && attempt > times) return result;
      const info = infoOf(result, attempt, start, rc);
      onAttempt?.(info);
      const wait = waitOf(result, info, options);
      if (wait === undefined) return result;
      if (wait > 0) await rc.sleep(wait, { signal: rc.signal });
    }
  };
}
