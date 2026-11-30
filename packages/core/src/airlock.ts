// airlock: classifies every failure of a call that throws untyped errors; the call gets the run's own signal and is waited for after an abort.
import { NEVER_ABORTED_SIGNAL } from './internal/context.ts';
import { reportEnding } from './internal/ending.ts';
import { err, ok } from './result.ts';
import type { OpResult } from './result.ts';
import type { Op, RunContext } from './types.ts';

export interface AirlockBaseOptions<E> {
  readonly classify: (thrown: unknown) => E;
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

export function airlock<E>(options: AirlockOptions<E>): Airlock<E> {
  const { classify } = options;
  return <A>(call: (signal: AbortSignal) => PromiseLike<A> | A): Op<A, E> =>
    async (_deps: object, ctx?: RunContext): Promise<OpResult<A, E>> => {
      const signal = ctx?.signal ?? NEVER_ABORTED_SIGNAL;
      if (signal.aborted) {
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
        if (isAborted(signal)) {
          reportEnding(ctx, { kind: 'failure', value: error, errors: [signal.reason] });
        }
        return err(error);
      }
      if (isAborted(signal)) {
        throw signal.reason;
      }
      return ok(value);
    };
}
