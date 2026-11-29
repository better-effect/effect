// fromPromise: lifts a promise-returning call into an op with a required error mapper.
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons are thrown as-is by design */
import { NEVER_ABORTED_SIGNAL } from './internal/context.ts';
import { err, ok } from './result.ts';
import type { Result } from './result.ts';
import type { Op, RunContext } from './types.ts';

// Waits for the call, or for the signal, whichever comes first. A result that lands together with an abort loses.
function settleOrAbort<A>(pending: PromiseLike<A> | A, signal: AbortSignal): Promise<A> {
  if (signal === NEVER_ABORTED_SIGNAL) {
    return Promise.resolve(pending);
  }
  return new Promise<A>((resolve, reject) => {
    const onAbort = (): void => {
      reject(signal.reason);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    const source = Promise.resolve(pending);
    source.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          reject(signal.reason);
        } else {
          resolve(value);
        }
      },
      (cause: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(signal.aborted ? signal.reason : cause);
      },
    );
  });
}

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

export function fromPromise<A, E>(
  f: (signal: AbortSignal) => PromiseLike<A> | A,
  mapError: (cause: unknown) => E,
): Op<A, E> {
  return async (_deps: object, ctx?: RunContext): Promise<Result<A, E>> => {
    const signal = ctx?.signal ?? NEVER_ABORTED_SIGNAL;
    if (signal.aborted) {
      throw signal.reason;
    }
    let pending: PromiseLike<A> | A;
    try {
      pending = f(signal);
    } catch (cause) {
      return err(mapError(cause));
    }
    try {
      return ok(await settleOrAbort(pending, signal));
    } catch (cause) {
      if (isAborted(signal) && Object.is(cause, signal.reason)) {
        throw cause;
      }
      return err(mapError(cause));
    }
  };
}
