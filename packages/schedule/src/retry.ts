import { DEFAULT_CLOCK, op, panic } from '@better-effect/core';
import type { Clock, Policy, PolicyInfo, RetryOnError } from '@better-effect/kernel';
import {
  isNonNegativeFinite,
  isNonNegativeInteger,
  isNonNegativeSafeInteger,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import type {
  AnyOp,
  Deps,
  ErrorOf,
  Idempotent,
  Op,
  OpContext,
  Result,
  RunContext,
  ValueOf,
} from '@better-effect/core';

const INVALID_TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';
const INVALID_DELAY_MESSAGE = 'retry needs a delay of 0 or more whole milliseconds';
const INVALID_SPACING_MESSAGE = 'retry takes a delay or a policy, not both';
const INVALID_POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

type RetryAfter<E> = false | ((error: E) => number | undefined);

/**
 * The number of extra tries `retry` makes when `times` is left out.
 *
 * @see https://better-effect.dev/api/schedule/DEFAULT_RETRY_TIMES
 */
export const DEFAULT_RETRY_TIMES = 3;

/**
 * The wait between tries, given as a fixed `delay` or as a `policy`, never both.
 *
 * @see https://better-effect.dev/api/schedule/Spacing
 */
export type Spacing<E, A> =
  | { readonly delay?: number; readonly policy?: never }
  | { readonly delay?: never; readonly policy?: Policy<E, A> };

/**
 * The options of `retry`: how many extra tries, how long to wait and what to retry.
 *
 * @see https://better-effect.dev/api/schedule/RetryOptions
 */
export type RetryOptions<A, E> = Spacing<E, A> & {
  readonly times?: number;
  readonly retryAfter?: false | ((error: E) => number | undefined);
  readonly retryOnError?: RetryOnError<E>;
  readonly retryIf?: (value: A) => boolean | PromiseLike<boolean>;
  readonly onAttempt?: (info: PolicyInfo<E, A>) => void;
};

/**
 * The type check of `retry` that asks for `idempotent` when the op can end with a `TimeoutLimitError`.
 * @see https://better-effect.dev/api/schedule/RetrySafe
 */
export type RetrySafe<O> = 0 extends 1 & ErrorOf<O>
  ? []
  : [Extract<ErrorOf<O>, { readonly name: 'TimeoutLimitError' }>] extends [never]
    ? []
    : O extends Idempotent
      ? []
      : [markTheOpIdempotent: never];

const readEnvironment = Object.freeze(
  op('environment')(async function environment(c) {
    return await Promise.resolve(c);
  }),
);

function wanted<E>(on: RetryOnError<E> | undefined, error: E): boolean | PromiseLike<boolean> {
  if (on === undefined) return true;
  if (typeof on === 'function') return on(error);
  const seen = propertyOf(error, 'name', isString);
  return (typeof on === 'string' ? [on] : on).some((tag) => tag === seen);
}

function holdsFields(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/**
 * Reads the wait in milliseconds from the `retryAfter` field of a failure, or gives `undefined` when there is no usable one.
 * @see https://better-effect.dev/api/schedule/DEFAULT_RETRY_AFTER
 */
export const DEFAULT_RETRY_AFTER = (failure: unknown): number | undefined => {
  if (!holdsFields(failure) || !Object.hasOwn(failure, 'retryAfter')) return undefined;
  const ms: unknown = Reflect.get(failure, 'retryAfter');
  return isNonNegativeFinite(ms) ? ms : undefined;
};

function hintOf<E>(error: E, reader: RetryAfter<E> | undefined): number {
  if (reader === false) return 0;
  const ms: unknown = (reader ?? DEFAULT_RETRY_AFTER)(error);
  return isNonNegativeFinite(ms) ? ms : 0;
}

function tagsOf<E>(on: RetryOnError<E> | undefined): RetryOnError<E> | undefined {
  return on === undefined || typeof on === 'string' || typeof on === 'function' ? on : [...on];
}

type Rc = OpContext<never, object>;
type Retriable<A, E> = Extract<Result<A, E>, { readonly kind: 'ok' | 'failure' }>;

function isRetriable<A, E>(result: Result<A, E>): result is Retriable<A, E> {
  return result.kind === 'ok' || result.kind === 'failure';
}

function monotonicOf(clock: Clock): number {
  return clock.monotonic === undefined ? clock.now() : clock.monotonic();
}

function elapsedReader(ctx?: RunContext): () => number {
  const clock = ctx?.clock ?? DEFAULT_CLOCK;
  const begun = monotonicOf(clock);
  return () => monotonicOf(clock) - begun;
}

function infoOf<A, E>(
  result: Retriable<A, E>,
  attempt: number,
  elapsed: number,
  startedAt: number,
  rc: Rc,
): PolicyInfo<E, A> {
  const base = { attempt, elapsed, startedAt, random: () => rc.random() };
  return result.kind === 'ok' ? { ...base, value: result.value } : { ...base, error: result.error };
}

function givesBoth({
  delay,
  policy,
}: {
  readonly delay?: unknown;
  readonly policy?: unknown;
}): boolean {
  return delay !== undefined && policy !== undefined;
}

interface Waits<A, E> {
  readonly delay: number | undefined;
  readonly policy: Policy<E, A> | undefined;
  readonly retryAfter: RetryAfter<E> | undefined;
}

interface Wants<A, E> {
  readonly retryIf: ((value: A) => boolean | PromiseLike<boolean>) | undefined;
  readonly retryOnError: RetryOnError<E> | undefined;
}

function waitOf<A, E>(
  result: Retriable<A, E>,
  info: PolicyInfo<E, A>,
  { delay, policy, retryAfter }: Waits<A, E>,
): number | undefined {
  const planned = policy === undefined ? (delay ?? 0) : policy(info);
  if (planned === undefined) return undefined;
  if (policy !== undefined && !isNonNegativeFinite(planned)) {
    return panic(new RangeError(INVALID_POLICY_RESULT_MESSAGE));
  }
  const asked = result.kind === 'ok' ? 0 : hintOf(result.error, retryAfter);
  return Math.ceil(Math.max(planned, asked));
}

function isTimes(value: unknown): value is number {
  return value === Number.POSITIVE_INFINITY || isNonNegativeSafeInteger(value);
}

async function wantsAgain<A, E>(
  result: Retriable<A, E>,
  { retryIf, retryOnError }: Wants<A, E>,
): Promise<boolean> {
  if (result.kind === 'ok') return retryIf !== undefined && (await retryIf(result.value));
  return wanted(retryOnError, result.error);
}

function notify<A, E>(hook: (info: PolicyInfo<E, A>) => void, info: PolicyInfo<E, A>): void {
  hook(info);
}

/**
 * Runs an op again after a retryable failure or value, up to the count and the policy; `times: Infinity` is for migrated retries, and `no-unbounded-retry` reports new uses outside deprecated code.
 * @see https://better-effect.dev/api/schedule/retry
 */
export function retry<O extends AnyOp>(
  target: O,
  options?: RetryOptions<ValueOf<O>, ErrorOf<O>>,
  ..._idempotency: RetrySafe<O>
): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
export function retry<A, E, R>(target: Op<A, E, R>, options: RetryOptions<A, E> = {}): Op<A, E, R> {
  const { times = DEFAULT_RETRY_TIMES, delay, onAttempt, policy, retryAfter, retryIf } = options;
  const retryOnError = tagsOf(options.retryOnError);
  const waits: Waits<A, E> = { delay, policy, retryAfter };
  const wants: Wants<A, E> = { retryIf, retryOnError };
  if (!isTimes(times)) {
    return panic(new RangeError(INVALID_TIMES_MESSAGE));
  }
  if (delay !== undefined && !isNonNegativeInteger(delay)) {
    return panic(new RangeError(INVALID_DELAY_MESSAGE));
  }
  if (givesBoth({ delay, policy })) {
    return panic(new RangeError(INVALID_SPACING_MESSAGE));
  }
  return async (deps: R, ctx?: RunContext) => {
    const seen = await readEnvironment({}, ctx);
    if (seen.kind !== 'ok') return seen;
    const rc = seen.value;
    const elapsed = elapsedReader(ctx);
    const start = rc.now();
    for (let attempt = 1; ; attempt += 1) {
      const result = await target(deps, { ...ctx, attempt });
      if (!isRetriable(result)) return result;
      if (!(await wantsAgain(result, wants))) return result;
      if (attempt > times) return result;
      const info = infoOf(result, attempt, elapsed(), start, rc);
      if (onAttempt !== undefined) notify(onAttempt, info);
      const wait = waitOf(result, info, waits);
      if (wait === undefined) return result;
      if (wait > 0) await rc.sleep(wait, { signal: rc.signal });
    }
  };
}
