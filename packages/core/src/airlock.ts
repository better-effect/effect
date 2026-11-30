// airlock: classifies every failure of a call that throws untyped errors; the call gets the run's own signal and is waited for after an abort.
import { DEFAULT_RANDOM, NEVER_ABORTED_SIGNAL, REAL_CLOCK } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { err, ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { Op, RunContext } from './types.ts';

export interface AirlockBaseOptions<E> {
  readonly classify: (thrown: unknown) => E;
}

/** A class whose instances an airlock can classify into (any `Tagged` class qualifies). */
export type FailureClass = abstract new (...args: never[]) => unknown;

/** A failure class that is safe to repeat: its instances carry `transient: true`. */
export type TransientClass = abstract new (...args: never[]) => { readonly transient: true };

/** Extra tries after a transient failure. */
export const AIRLOCK_RETRY_TIMES = 3;
/** Wait before the first extra try, in ms. */
export const AIRLOCK_RETRY_BASE_MS = 100;
/** Growth of the wait per extra try. */
export const AIRLOCK_RETRY_FACTOR = 2;
/** Upper bound of one wait, in ms. */
export const AIRLOCK_RETRY_MAX_DELAY_MS = 2000;

/** How transient failures are retried; each wait is `random() * min(maxDelay, base * factor ** (try - 1))`. */
export interface AirlockRetry {
  readonly times?: number;
  readonly base?: number;
  readonly factor?: number;
  readonly maxDelay?: number;
}

export interface TransientAirlockOptions<
  E,
  T extends readonly TransientClass[],
> extends AirlockBaseOptions<E> {
  readonly transient: T;
  readonly retry?: AirlockRetry;
}

export interface NoRetryAirlockOptions<
  E,
  T extends readonly TransientClass[],
> extends AirlockBaseOptions<E> {
  readonly transient: T;
  readonly retry: false;
}

// `retry: false` is the explicit "never retry" marker; without a transient list nothing retries either way.
export interface AirlockOptions<E> extends AirlockBaseOptions<E> {
  readonly retry?: false;
}

export type Airlock<E> = <A>(call: (signal: AbortSignal) => PromiseLike<A> | A) => Op<A, E>;

// Read through a function so the flag is not narrowed across awaits.
function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

// A rejection that is the abort itself (the reason, or a library's own AbortError after the abort) is not a failure.
function isAbortEcho(thrown: unknown, signal: AbortSignal): boolean {
  return (
    isAborted(signal) &&
    (Object.is(thrown, signal.reason) || (thrown instanceof Error && thrown.name === 'AbortError'))
  );
}

export function airlock<E>(options: AirlockOptions<E>): Airlock<E>;
export function airlock<E, const T extends readonly TransientClass[]>(
  options: NoRetryAirlockOptions<E, T>,
): Airlock<E>;
export function airlock<E, const T extends readonly TransientClass[]>(
  options: TransientAirlockOptions<E, T>,
): Airlock<Exclude<E, InstanceType<T[number]>>>;
export function airlock(options: {
  readonly classify: (thrown: unknown) => unknown;
  readonly transient?: readonly TransientClass[];
  readonly retry?: AirlockRetry | false;
}): Airlock<unknown> {
  const { classify, transient = [], retry } = options;
  const policy = retry === false ? undefined : (retry ?? {});
  const times = policy?.times ?? AIRLOCK_RETRY_TIMES;
  if (!Number.isSafeInteger(times) || times < 0) {
    throw new RangeError('airlock: times must be a count');
  }
  const base = policy?.base ?? AIRLOCK_RETRY_BASE_MS;
  const factor = policy?.factor ?? AIRLOCK_RETRY_FACTOR;
  const maxDelay = policy?.maxDelay ?? AIRLOCK_RETRY_MAX_DELAY_MS;
  return <A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Op<A, unknown> =>
    async (_deps: object, ctx?: RunContext): Promise<OpResult<A, unknown>> => {
      const signal = ctx?.signal ?? NEVER_ABORTED_SIGNAL;
      for (let attempt = 0; ; attempt += 1) {
        if (isAborted(signal)) {
          throw signal.reason;
        }
        let value: A;
        try {
          value = await call(signal);
        } catch (thrown) {
          if (isAbortEcho(thrown, signal)) {
            throw signal.reason;
          }
          const error = classify(thrown);
          if (policy !== undefined && transient.some((each) => error instanceof each)) {
            if (isAborted(signal)) {
              throw signal.reason;
            }
            if (attempt >= times) {
              throw error;
            }
            const wait =
              (ctx?.random ?? DEFAULT_RANDOM)() * Math.min(maxDelay, base * factor ** attempt);
            await (ctx?.clock ?? REAL_CLOCK).sleep(wait, { signal });
            continue;
          }
          if (isAborted(signal)) {
            reportEnding(ctx, { kind: 'failure', value: error, errors: [signal.reason] });
          }
          return err(error);
        }
        if (isAborted(signal)) {
          throw signal.reason;
        }
        return ok(value);
      }
    };
}
