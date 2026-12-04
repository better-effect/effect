import { isAborted, monotonicNow, resolveContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { err, ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { Clock, Op, RunContext, TagOf } from './types.ts';

/** The part of the airlock options that turns an untyped thrown value into a typed failure. */
export interface AirlockBaseOptions<E> {
  readonly classify: (thrown: unknown) => E;
}

/** A class whose instances an airlock can classify a thrown value into. */
export type FailureClass = abstract new (...args: never[]) => unknown;

/** How many extra times an airlock tries a call again when `times` is not given. */
export const AIRLOCK_RETRY_TIMES = 3;
/** The longest wait, in milliseconds, before the first retry of the default backoff. */
export const AIRLOCK_RETRY_BASE = 100;
/** How much the longest wait of the default backoff grows with each further retry. */
export const AIRLOCK_RETRY_FACTOR = 2;
/** The longest wait, in milliseconds, that the default backoff grows to. */
export const AIRLOCK_RETRY_MAX_DELAY = 2000;

const TIMES_MESSAGE = 'airlock: times must be a count';
const DELAY_MESSAGE = 'airlock: delay must be whole milliseconds';
const SPACING_MESSAGE = 'airlock: give delay or policy, not both';
const POLICY_MESSAGE = 'airlock: policy must return milliseconds of 0 or more, or undefined';

type AirlockPolicyInfo<E> = {
  readonly attempt: number;
  readonly elapsed: number;
  readonly startedAt: number;
  readonly random: () => number;
  readonly error: E;
};

type AirlockSpacing<E> =
  | { readonly delay?: number; readonly policy?: never }
  | {
      readonly delay?: never;
      readonly policy?: (info: AirlockPolicyInfo<E>) => number | undefined;
    };

type RetryChoice<E> =
  | TagOf<E>
  | readonly TagOf<E>[]
  | ((failure: E) => boolean | PromiseLike<boolean>)
  | false;

/** `classify` plus the retry fields of `retry()`; `retryOnError: false` turns retry off. */
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
  readonly retryOnError?: RetryChoice<NoInfer<E>>;
  readonly times?: number;
} & AirlockSpacing<NoInfer<E>>;

interface RetryRules<E> {
  readonly retryOnError: RetryChoice<E>;
  readonly times: number;
  readonly delay: number | undefined;
  readonly policy: ((info: AirlockPolicyInfo<E>) => number | undefined) | undefined;
}

function propertyOf(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
}

/** True only when `failure` is an object whose `transient` property reads exactly `true`. */
export const isTransient = (failure: unknown): boolean => propertyOf(failure, 'transient') === true;

/** Runs a call that throws untyped errors as an op with typed failures. */
export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;

function isAbortEcho(thrown: unknown, signal: AbortSignal): boolean {
  return (
    isAborted(signal) &&
    (Object.is(thrown, signal.reason) || (thrown instanceof Error && thrown.name === 'AbortError'))
  );
}

function checkTimes(times: number): void {
  if (!Number.isSafeInteger(times) || times < 0) {
    throw new RangeError(TIMES_MESSAGE);
  }
}

function checkSpacing(delay: number | undefined, policy: unknown): void {
  if (delay === undefined) return;
  if (policy !== undefined) {
    throw new RangeError(SPACING_MESSAGE);
  }
  if (!Number.isInteger(delay) || delay < 0) {
    throw new RangeError(DELAY_MESSAGE);
  }
}

function selects<E>(choice: RetryChoice<E>, error: E): boolean | PromiseLike<boolean> {
  if (choice === false) return false;
  if (typeof choice === 'function') return choice(error);
  const tags: readonly unknown[] = typeof choice === 'string' ? [choice] : choice;
  return tags.includes(propertyOf(error, 'name'));
}

function backoffWait(attempt: number, random: () => number): number {
  const ceiling = Math.min(
    AIRLOCK_RETRY_MAX_DELAY,
    AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR ** (attempt - 1),
  );
  return random() * ceiling;
}

function plannedWait<E>(rules: RetryRules<E>, info: AirlockPolicyInfo<E>): number | undefined {
  if (rules.policy === undefined) return rules.delay ?? backoffWait(info.attempt, info.random);
  const asked = rules.policy(info);
  if (asked !== undefined && !(Number.isFinite(asked) && asked >= 0)) {
    throw new RangeError(POLICY_MESSAGE);
  }
  return asked;
}

function hintedWait(error: unknown): number {
  const hint = propertyOf(error, 'retryAfter');
  return typeof hint === 'number' && Number.isFinite(hint) && hint > 0 ? hint : 0;
}

function waitOf<E>(rules: RetryRules<E>, info: AirlockPolicyInfo<E>): number | undefined {
  const planned = plannedWait(rules, info);
  return planned === undefined ? undefined : Math.ceil(Math.max(planned, hintedWait(info.error)));
}

interface AirlockRun {
  readonly signal: AbortSignal;
  readonly clock: Clock;
  readonly infoOf: <E>(attempt: number, error: E) => AirlockPolicyInfo<E>;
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

/** Builds an airlock: every failure of a call is classified, and the ones to retry are tried again. */
export function airlock<E>(options: AirlockOptions<E>): Airlock<E> {
  const { classify, retryOnError = isTransient, times = AIRLOCK_RETRY_TIMES } = options;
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
        try {
          value = await call(signal);
        } catch (thrown) {
          if (isAbortEcho(thrown, signal)) {
            throw signal.reason;
          }
          const error = classify(thrown);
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
