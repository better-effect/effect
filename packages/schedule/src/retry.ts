import { panic } from '@better-effect/core';
import type { Policy, PolicyInfo, RetryOnError } from '@better-effect/kernel';
import { notImplemented } from '@better-effect/kernel';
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
  ValueOf,
} from '@better-effect/core';
import type { AttemptEvent } from './attempt.ts';
import { withEnvironment } from './environment.ts';

const INVALID_TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';
const INVALID_DELAY_MESSAGE = 'retry needs a delay of 0 or more whole milliseconds';
const INVALID_POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

type RetryAfter<E> = false | ((error: E) => number | undefined);

interface RetryBase<A, E> {
  readonly delay?: number;
  readonly retryAfter?: RetryAfter<E>;
  readonly retryOnError?: RetryOnError<E>;
  readonly retryIf?: (value: A) => boolean | Promise<boolean>;
}

/**
 * The options of `retry`: how often it runs the op again, how long it waits and which results count.
 * @see https://better-effect.dev/api/schedule/RetryOptions
 */
export type RetryOptions<A, E> = RetryBase<A, E> & {
  readonly onAttempt?: (event: AttemptEvent<A, E> & PolicyInfo<E, A>) => void;
} & (
    | {
        readonly times: number;
        readonly policy?: Policy<E, A>;
      }
    | {
        readonly times?: number;
        readonly policy: Policy<E, A>;
      }
  );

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

function infoOf<A, E>(
  result: Retriable<A, E>,
  attempt: number,
  startedAt: number,
  rc: Rc,
): PolicyInfo<E, A> {
  const base = { attempt, elapsed: rc.now() - startedAt, startedAt, random: () => rc.random() };
  return result.kind === 'ok' ? { ...base, value: result.value } : { ...base, error: result.error };
}

interface Waits<A, E> {
  readonly delay: number | undefined;
  readonly policy: Policy<E, A> | undefined;
  readonly retryAfter: RetryAfter<E> | undefined;
}

interface Wants<A, E> {
  readonly retryIf: ((value: A) => boolean | Promise<boolean>) | undefined;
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

type Notify = <A, E>(
  hook: (event: AttemptEvent<A, E> & PolicyInfo<E, A>) => void,
  info: PolicyInfo<E, A>,
) => void;

function isNotify(value: unknown): value is Notify {
  return typeof value === 'function';
}

const notImplementedValue: unknown = notImplemented;
const notify: Notify = (hook, info) => {
  if (!isNotify(notImplementedValue))
    return panic(new TypeError('notImplemented must be callable'));
  notImplementedValue(hook, info);
};

/**
 * `times: Infinity` is for migrated retries; `no-unbounded-retry` reports new uses outside deprecated code.
 * @see https://better-effect.dev/api/schedule/retry
 */
export function retry<O extends AnyOp>(
  target: O,
  options: RetryOptions<ValueOf<O>, ErrorOf<O>>,
  ..._idempotency: RetrySafe<O>
): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
export function retry<A, E, R>(target: Op<A, E, R>, options: RetryOptions<A, E>): Op<A, E, R> {
  const { times, delay, onAttempt, policy, retryAfter, retryIf } = options;
  const retryOnError = tagsOf(options.retryOnError);
  const waits: Waits<A, E> = { delay, policy, retryAfter };
  const wants: Wants<A, E> = { retryIf, retryOnError };
  if (times !== undefined && !isTimes(times)) {
    return panic(new RangeError(INVALID_TIMES_MESSAGE));
  }
  if (delay !== undefined && !isNonNegativeInteger(delay)) {
    return panic(new RangeError(INVALID_DELAY_MESSAGE));
  }
  return withEnvironment<A, E, R>(async (deps, ctx, rc) => {
    const start = rc.now();
    for (let attempt = 1; ; attempt += 1) {
      const result = await target(deps, { ...ctx, attempt });
      if (!isRetriable(result)) return result;
      if (!(await wantsAgain(result, wants))) return result;
      if (times !== undefined && attempt > times) return result;
      const info = infoOf(result, attempt, start, rc);
      if (onAttempt !== undefined) notify(onAttempt, info);
      const wait = waitOf(result, info, waits);
      if (wait === undefined) return result;
      if (wait > 0) await rc.sleep(wait, { signal: rc.signal });
    }
  });
}
