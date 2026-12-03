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

/**
 * The record `retry` hands to a policy and to `onAttempt` at each retry decision. A recipe that
 * drives a policy by hand builds the same record.
 */
export interface PolicyInfo<E = unknown, A = unknown> {
  /** Number of runs finished so far: 1 at the first decision. */
  readonly attempt: number;
  /** Milliseconds on the run's clock since the first run started. */
  readonly elapsed: number;
  /** What the run's clock read when the first run started; every record of one run holds the same. */
  readonly startedAt: number;
  /** Typed failure of the run that just ended; absent when that run ended with a value. */
  readonly error?: E;
  /** Value of the run that just ended, when `retryIf` asked for another one; absent after a failure. */
  readonly value?: A;
  /** A number in [0, 1) from the run's random source. */
  random(): number;
}

/**
 * Returns the milliseconds to wait before the next run, or `undefined` to stop. A `retryAfter`
 * on the failure replaces a returned wait. A policy that throws ends the retry with that defect.
 * A result that is negative, `NaN` or infinite ends the retry with a `RangeError` defect.
 */
export type Policy<E = unknown, A = unknown> = (info: PolicyInfo<E, A>) => number | undefined;

/** Which typed failures are run again: one name, a list of names, or a test of the failure. */
export type RetryOnError<E> =
  | TagOf<E>
  | readonly TagOf<E>[]
  | ((error: E) => boolean | Promise<boolean>);

interface RetryBase<A, E> {
  /** Milliseconds between runs when there is no `policy`; a `retryAfter` on the failure replaces it. */
  readonly delay?: number;
  /** The typed failures that are run again; all of them when absent. */
  readonly retryOnError?: RetryOnError<E>;
  /** Asks for another run after a successful one; values are final when absent. */
  readonly retryIf?: (value: A) => boolean | Promise<boolean>;
  /** Called once per retry decision, before the wait, with the record the policy receives. */
  readonly onAttempt?: (info: PolicyInfo<E, A>) => void;
}

/** How `retry` decides whether to run the op again, and after how long. */
export type RetryOptions<A, E> = RetryBase<A, E> &
  (
    | {
        /** The most runs added after the first one. */
        readonly times: number;
        /** Chooses each wait, or stops the retry. */
        readonly policy?: Policy<E, A>;
      }
    | {
        /** The most runs added after the first one. When omitted, retries have no count limit. */
        readonly times?: number;
        /** Chooses each wait, or stops the retry. */
        readonly policy: Policy<E, A>;
      }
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
export const INVALID_POLICY_RESULT_MESSAGE =
  'retry needs a policy result of 0 or more milliseconds, or undefined to stop';

// Reads the run's own sleep, clock and random source through core's context.
const environment = op('environment')(function environment(c) {
  return Promise.resolve(c);
});

function wholeNumber(n: number | undefined): boolean {
  return n === undefined || (Number.isInteger(n) && n >= 0);
}

// What a policy may ask to wait; untyped code can return anything.
function usableWait(ms: number): boolean {
  return Number.isFinite(ms) && ms >= 0;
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

// The record holds the failure or the value of the run, never both keys.
function infoOf<A, E>(
  result: Retriable<A, E>,
  attempt: number,
  startedAt: number,
  rc: Rc,
): PolicyInfo<E, A> {
  const base = { attempt, elapsed: rc.now() - startedAt, startedAt, random: () => rc.random() };
  return result.kind === 'ok' ? { ...base, value: result.value } : { ...base, error: result.error };
}

// Milliseconds to sleep before the next attempt; undefined when the policy says to stop.
function waitOf<A, E>(
  result: Retriable<A, E>,
  info: PolicyInfo<E, A>,
  { delay, policy }: RetryOptions<A, E>,
): number | undefined {
  const planned = policy === undefined ? delay : policy(info);
  if (planned === undefined) return policy === undefined ? 0 : undefined;
  // Checked before the hint is read, so a hint never hides a bad result.
  if (policy !== undefined && !usableWait(planned)) {
    throw new RangeError(INVALID_POLICY_RESULT_MESSAGE);
  }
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

/** Runs the op again after a typed failure, or after a value that `retryIf` asks to run again. */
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
