// airlock: classifies every failure of a call that throws untyped errors; the call gets the run's own signal and is waited for after an abort.
import { isAborted, resolveContext } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { err, ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { Op, RunContext, TagOf } from './types.ts';

export interface AirlockBaseOptions<E> {
  readonly classify: (thrown: unknown) => E;
}

/** A class whose instances an airlock can classify into (any `NamedError` class qualifies). */
export type FailureClass = abstract new (...args: never[]) => unknown;

/** Extra tries after a transient failure. */
export const AIRLOCK_RETRY_TIMES = 3;
/** Wait before the first extra try, in ms. */
export const AIRLOCK_RETRY_BASE_MS = 100;
/** Growth of the wait per extra try. */
export const AIRLOCK_RETRY_FACTOR = 2;
/** Upper bound of one wait, in ms. */
export const AIRLOCK_RETRY_MAX_DELAY_MS = 2000;

/** What a `policy` reads before each wait; a policy written for `retry()` fits. */
type AirlockPolicyInfo<E> = {
  /** The 1-based number of the try that failed. */
  readonly attempt: number;
  /** Milliseconds on the run clock's monotonic reading since the run started. */
  readonly elapsed: number;
  /** What the run clock read when the run started; every record of one run holds the same. */
  readonly startedAt: number;
  /** A number in [0, 1) from the run's random source. */
  readonly random: () => number;
  /** The classified failure of the try that just ended. */
  readonly error: E;
};

/** How the wait before an extra try is chosen: a fixed delay or a policy, never both. */
type AirlockSpacing<E> =
  | { readonly delay?: number; readonly policy?: never }
  | {
      readonly delay?: never;
      readonly policy?: (info: AirlockPolicyInfo<E>) => number | undefined;
    };

/** `classify` plus the retry fields of `retry()`; `retryOnError: false` turns retry off. */
export type AirlockOptions<E> = AirlockBaseOptions<E> & {
  /** The failures that are tried again; the ones flagged transient when absent. */
  readonly retryOnError?:
    | TagOf<NoInfer<E>>
    | readonly TagOf<NoInfer<E>>[]
    | ((failure: NoInfer<E>) => boolean | PromiseLike<boolean>)
    | false;
  /** The most tries added after the first one, also when there is a policy. */
  readonly times?: number;
} & AirlockSpacing<NoInfer<E>>;

/** True only when `failure` is an object whose `transient` property reads exactly `true`. */
export const isTransient: (failure: unknown) => boolean = () => {
  throw new Error('not implemented');
};

export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;

// A rejection that is the abort itself (the reason, or a library's own AbortError after the abort) is not a failure.
function isAbortEcho(thrown: unknown, signal: AbortSignal): boolean {
  return (
    isAborted(signal) &&
    (Object.is(thrown, signal.reason) || (thrown instanceof Error && thrown.name === 'AbortError'))
  );
}

export function airlock<E>(options: AirlockOptions<E>): Airlock<E>;
export function airlock(options: {
  readonly classify: (thrown: unknown) => unknown;
  readonly transient?: readonly FailureClass[];
  readonly retry?:
    | {
        readonly times?: number;
        readonly base?: number;
        readonly factor?: number;
        readonly maxDelay?: number;
      }
    | false;
}): Airlock<unknown> {
  const { classify, transient, retry } = options;
  // `retry: false` keeps the defaults for validation, but nothing is retried (see below).
  const policy = retry || {};
  const times = policy.times ?? AIRLOCK_RETRY_TIMES;
  if (!Number.isSafeInteger(times) || times < 0) {
    throw new RangeError('airlock: times must be a count');
  }
  const base = policy.base ?? AIRLOCK_RETRY_BASE_MS;
  const factor = policy.factor ?? AIRLOCK_RETRY_FACTOR;
  const maxDelay = policy.maxDelay ?? AIRLOCK_RETRY_MAX_DELAY_MS;
  // The wait before the next try; past the last try the transient failure itself is thrown.
  const backoff = (attempt: number, error: unknown): number => {
    if (attempt >= times) {
      throw error;
    }
    return Math.min(maxDelay, base * factor ** attempt);
  };
  return <A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Op<A, unknown> =>
    async (_deps: object, ctx?: RunContext): Promise<OpResult<A, unknown>> => {
      const { signal, clock, random } = resolveContext(ctx);
      for (let attempt = 0; ; attempt += 1) {
        signal.throwIfAborted();
        let value: A;
        try {
          value = await call(signal);
        } catch (thrown) {
          if (isAbortEcho(thrown, signal)) {
            throw signal.reason;
          }
          const error = classify(thrown);
          if (retry !== false && transient?.some((each) => error instanceof each) === true) {
            signal.throwIfAborted();
            const wait = backoff(attempt, error) * random();
            await clock.sleep(wait, { signal });
            continue;
          }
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
