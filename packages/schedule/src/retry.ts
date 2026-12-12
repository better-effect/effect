import { op, panic } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';
import {
  isNonNegativeFinite,
  isNonNegativeInteger,
  isNonNegativeSafeInteger,
  isString,
  propertyOf,
} from '@better-effect/kernel/guards';
import { retryAfterOf } from '@better-effect/kernel/internal';
import type {
  AnyOp,
  Deps,
  ErrorOf,
  Idempotent,
  Op,
  OpContext,
  Result,
  RunContext,
  NameOf,
  ValueOf,
} from '@better-effect/core';

const INVALID_TIMES_MESSAGE = 'retry needs times of 0 or more, as a whole number';
const INVALID_DELAY_MESSAGE = 'retry needs a delay of 0 or more whole milliseconds';
const INVALID_POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

export interface PolicyInfo<E = unknown, A = unknown> {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly error?: E;
  readonly value?: A;
  random: () => number;
}

export type Policy<E = unknown, A = unknown> = (info: PolicyInfo<E, A>) => number | undefined;

export type RetryOnError<E> =
  | NameOf<E>
  | readonly NameOf<E>[]
  | ((error: E) => boolean | Promise<boolean>);

type RetryAfter<E> = false | ((error: E) => number | undefined);

interface RetryBase<A, E> {
  readonly delay?: number;
  readonly retryAfter?: RetryAfter<E>;
  readonly retryOnError?: RetryOnError<E>;
  readonly retryIf?: (value: A) => boolean | Promise<boolean>;
  readonly onAttempt?: (info: PolicyInfo<E, A>) => void;
}

export type RetryOptions<A, E> = RetryBase<A, E> &
  (
    | {
        readonly times: number;
        readonly policy?: Policy<E, A>;
      }
    | {
        readonly times?: number;
        readonly policy: Policy<E, A>;
      }
  );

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

function wanted<E>(on: RetryOnError<E> | undefined, error: E): boolean | Promise<boolean> {
  if (on === undefined) return true;
  if (typeof on === 'function') return on(error);
  const seen = propertyOf(error, 'name', isString);
  return (typeof on === 'string' ? [on] : on).some((tag) => tag === seen);
}

export const DEFAULT_RETRY_AFTER: (error: unknown) => number | undefined = notImplemented;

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
}

interface Wants<A, E> {
  readonly retryIf: ((value: A) => boolean | Promise<boolean>) | undefined;
  readonly retryOnError: RetryOnError<E> | undefined;
}

function waitOf<A, E>(
  result: Retriable<A, E>,
  info: PolicyInfo<E, A>,
  { delay, policy }: Waits<A, E>,
): number | undefined {
  const planned = policy === undefined ? (delay ?? 0) : policy(info);
  if (planned === undefined) return undefined;
  if (policy !== undefined && !isNonNegativeFinite(planned)) {
    return panic(new RangeError(INVALID_POLICY_RESULT_MESSAGE));
  }
  const asked = result.kind === 'ok' ? 0 : retryAfterOf(result.error);
  return Math.ceil(Math.max(planned, asked));
}

async function wantsAgain<A, E>(
  result: Retriable<A, E>,
  { retryIf, retryOnError }: Wants<A, E>,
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
  const { times, delay, onAttempt, policy, retryIf, retryOnError } = options;
  const waits: Waits<A, E> = { delay, policy };
  const wants: Wants<A, E> = { retryIf, retryOnError };
  if (times !== undefined && !isNonNegativeSafeInteger(times)) {
    return panic(new RangeError(INVALID_TIMES_MESSAGE));
  }
  if (delay !== undefined && !isNonNegativeInteger(delay)) {
    return panic(new RangeError(INVALID_DELAY_MESSAGE));
  }
  return async (deps: R, ctx?: RunContext) => {
    const seen = await readEnvironment({}, ctx);
    if (seen.kind !== 'ok') return seen;
    const rc = seen.value;
    const start = rc.now();
    for (let attempt = 1; ; attempt += 1) {
      const result = await target(deps, { ...ctx, attempt });
      if (!isRetriable(result)) return result;
      if (!(await wantsAgain(result, wants))) return result;
      if (times !== undefined && attempt > times) return result;
      const info = infoOf(result, attempt, start, rc);
      onAttempt?.(info);
      const wait = waitOf(result, info, waits);
      if (wait === undefined) return result;
      if (wait > 0) await rc.sleep(wait, { signal: rc.signal });
    }
  };
}
