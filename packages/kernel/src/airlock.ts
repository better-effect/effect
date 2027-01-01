import {
  isBoolean,
  isNonNegativeFinite,
  isNonNegativeInteger,
  isNonNegativeSafeInteger,
  isString,
  propertyOf,
} from './guards.ts';
import { settle } from './outcome.ts';
import { panic } from './panic.ts';
import { Adoption, ADOPT_RUN } from './internal/abandon.ts';
import { waitOrAbort } from './internal/abort-wait.ts';
import { isAborted, monotonicNow, resolveContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { retryAfterOf } from './internal/retry-after.ts';
import { err, ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { Policy, PolicyInfo, RetryDelay, RetryOnError } from './retry.ts';
import type { Clock, Op, RunContext } from './types.ts';

/**
 * The options that every `airlock` needs: how it turns a thrown value into a failure.
 *
 * @see https://better-effect.dev/api/core/AirlockBaseOptions
 */
export interface AirlockBaseOptions<E> {
  readonly classify: (thrown: unknown) => E;
}

/**
 * The type of any failure class, whatever arguments its constructor takes.
 *
 * @see https://better-effect.dev/api/core/FailureClass
 */
export type FailureClass = abstract new (...args: never[]) => unknown;

/**
 * The largest number of retries that `airlock` makes when the caller gives no `times`.
 *
 * @see https://better-effect.dev/api/core/AIRLOCK_RETRY_TIMES
 */
export const AIRLOCK_RETRY_TIMES = 3;

/**
 * The upper limit, in milliseconds, of the first default wait of `airlock` before a retry.
 *
 * @see https://better-effect.dev/api/core/AIRLOCK_RETRY_BASE
 */
export const AIRLOCK_RETRY_BASE = 100;

/**
 * The number that multiplies the upper limit of the default wait of `airlock` after each retry.
 *
 * @see https://better-effect.dev/api/core/AIRLOCK_RETRY_FACTOR
 */
export const AIRLOCK_RETRY_FACTOR = 2;

/**
 * The value, in milliseconds, that the upper limit of the default wait of `airlock` never passes.
 *
 * @see https://better-effect.dev/api/core/AIRLOCK_RETRY_MAX_DELAY
 */
export const AIRLOCK_RETRY_MAX_DELAY = 2000;

const TIMES_MESSAGE = 'airlock: times must be a count';
const DELAY_MESSAGE = 'airlock: delay must be whole milliseconds';
const SPACING_MESSAGE = 'airlock: give delay or policy, not both';
const POLICY_MESSAGE = 'airlock: policy must return milliseconds of 0 or more, or undefined';

/**
 * The options of `airlock`: how it classifies a thrown value, which failures it retries, how often and how far apart, and the `abandonOnAbort` option (default: `false`) for abandoning a pending call on abort.
 *
 * @see https://better-effect.dev/api/core/AirlockOptions
 */
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
  readonly abandonOnAbort?: boolean;
  readonly retryOnError?: RetryOnError<NoInfer<E>> | false;
  readonly times?: number;
} & RetryDelay<NoInfer<E>>;

/**
 * Whether an airlock abandons a pending call when its run signal aborts by default.
 *
 * @see https://better-effect.dev/api/core/DEFAULT_ABANDON_ON_ABORT
 */
export const DEFAULT_ABANDON_ON_ABORT = false;

interface RetryRules<E> {
  readonly retryOnError: RetryOnError<E> | false;
  readonly times: number;
  readonly delay: number | undefined;
  readonly policy: Policy<E> | undefined;
}

/**
 * Tells whether a failure carries the flag `transient: true`.
 *
 * @see https://better-effect.dev/api/core/isTransient
 */
export const isTransient = (failure: unknown): boolean =>
  propertyOf(failure, 'transient', isBoolean) === true;

/**
 * The function that `airlock` returns: it turns a call that can throw or reject into an op with typed failures.
 *
 * @see https://better-effect.dev/api/core/Airlock
 */
export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;

function isAbortEcho(thrown: unknown, signal: AbortSignal, abandons: boolean): boolean {
  return (
    isAborted(signal) &&
    (abandons ||
      Object.is(thrown, signal.reason) ||
      (thrown instanceof Error && thrown.name === 'AbortError'))
  );
}

function checkTimes(times: number): void {
  if (!isNonNegativeSafeInteger(times)) {
    return panic(new RangeError(TIMES_MESSAGE));
  }
}

function checkSpacing(delay: number | undefined, policy: unknown): void {
  if (delay === undefined) return;
  if (policy !== undefined) {
    return panic(new RangeError(SPACING_MESSAGE));
  }
  if (!isNonNegativeInteger(delay)) {
    return panic(new RangeError(DELAY_MESSAGE));
  }
}

function selects<E>(choice: RetryOnError<E> | false, error: E): boolean | PromiseLike<boolean> {
  if (choice === false) return false;
  if (typeof choice === 'function') return choice(error);
  const tags: readonly unknown[] = typeof choice === 'string' ? [choice] : choice;
  return tags.includes(propertyOf(error, 'name', isString));
}

function backoffWait(attempt: number, random: () => number): number {
  const ceiling = Math.min(
    AIRLOCK_RETRY_MAX_DELAY,
    AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** (attempt - 1),
  );
  return random() * ceiling;
}

function plannedWait<E>(rules: RetryRules<E>, info: PolicyInfo<E>): number | undefined {
  if (rules.policy === undefined) return rules.delay ?? backoffWait(info.attempt, info.random);
  const asked = rules.policy(info);
  if (asked !== undefined && !isNonNegativeFinite(asked)) {
    return panic(new RangeError(POLICY_MESSAGE));
  }
  return asked;
}

function waitOf<E>(rules: RetryRules<E>, info: PolicyInfo<E>): number | undefined {
  const planned = plannedWait(rules, info);
  return planned === undefined ? undefined : Math.ceil(Math.max(planned, retryAfterOf(info.error)));
}

interface AirlockRun {
  readonly signal: AbortSignal;
  readonly clock: Clock;
  readonly infoOf: <E>(attempt: number, error: E) => PolicyInfo<E>;
}

function startRun(ctx: RunContext | undefined): AirlockRun {
  const { signal, clock, random } = resolveContext(ctx);
  const startedAt = clock.now();
  const begun = monotonicNow(clock);
  return {
    signal,
    clock,
    infoOf: <E>(attempt: number, error: E) => ({
      attempt,
      elapsed: monotonicNow(clock) - begun,
      startedAt,
      random,
      error,
    }),
  };
}

async function waitedForRetry<E>(
  rules: RetryRules<E>,
  { signal, clock, infoOf }: AirlockRun,
  attempt: number,
  error: E,
): Promise<boolean> {
  if (!(await selects(rules.retryOnError, error))) return false;
  signal.throwIfAborted();
  if (attempt > rules.times) return false;
  const wait = waitOf(rules, infoOf(attempt, error));
  if (wait === undefined) return false;
  if (wait > 0) await clock.sleep(wait, { signal });
  return true;
}

function joinAbandoned(ctx: RunContext | undefined, work: Promise<unknown> | undefined): void {
  if (ctx === undefined || work === undefined) return;
  const owner: unknown = Reflect.get(ctx, ADOPT_RUN);
  if (owner instanceof Adoption) {
    owner.adopt('airlock', settle(async () => ok(await work))({}));
  }
}

/**
 * Makes a function that turns a call that can throw or reject into an op, and retries the failures that the options select.
 *
 * @see https://better-effect.dev/api/core/airlock
 */
export function airlock<E>(options: AirlockOptions<E>): Airlock<E> {
  const { classify, retryOnError = isTransient, times = AIRLOCK_RETRY_TIMES } = options;
  const abandons = options.abandonOnAbort === true;
  const rules: RetryRules<E> = {
    retryOnError,
    times,
    delay: options.delay,
    policy: options.policy,
  };
  checkTimes(rules.times);
  checkSpacing(rules.delay, rules.policy);
  return <A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Op<A, E> =>
    async (_deps: object, ctx?: RunContext): Promise<OpResult<A, E>> => {
      const current = startRun(ctx);
      const { signal } = current;
      for (let attempt = 1; ; attempt += 1) {
        signal.throwIfAborted();
        let value: A;
        let work: Promise<A> | undefined;
        try {
          if (abandons) {
            work = Promise.resolve(call(signal));
            value = await waitOrAbort(work, signal);
          } else {
            value = await call(signal);
          }
        } catch (error_) {
          if (isAbortEcho(error_, signal, abandons)) {
            joinAbandoned(ctx, work);
            return panic(signal.reason);
          }
          const error = classify(error_);
          if (await waitedForRetry(rules, current, attempt, error)) continue;
          if (isAborted(signal)) {
            reportEnding(ctx, { kind: 'failure', value: error, errors: [signal.reason] });
          }
          return err(error);
        }
        signal.throwIfAborted();
        return ok(value);
      }
    };
}
