// Small async helpers for the specs. Test code only; frozen once committed.

export interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
  readonly reject: (reason: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Lets promise continuations and one queued macrotask run. */
export async function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Flushes several times: chains of awaits inside combinators need more than one turn. */
export async function flushAll(times = 5): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await flush();
  }
}

/** Marks a promise as handled so an early rejection fails the test at its own await. */
export async function early<T>(pending: PromiseLike<T>): Promise<T> {
  const wrapped = Promise.resolve(pending);
  void wrapped.catch(() => undefined);
  return wrapped;
}

/** Watches whether a promise has settled yet, without changing how it settles. */
export function watch<T>(pending: Promise<T>): { readonly isDone: () => boolean } {
  let done = false;
  void pending.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  return { isDone: () => done };
}

/** Rejects with the signal's reason as soon as it fires (an abort-aware wait). */
export async function untilAborted(signal: AbortSignal): Promise<never> {
  const waiting = deferred<never>();
  if (signal.aborted) {
    waiting.reject(signal.reason);
  } else {
    signal.addEventListener(
      'abort',
      () => {
        waiting.reject(signal.reason);
      },
      { once: true },
    );
  }
  return waiting.promise;
}

export interface Gate {
  readonly promise: Promise<undefined>;
  readonly resolve: () => void;
}

/** A promise that settles when the test says so (a gate). */
export function gate(): Gate {
  const inner = deferred<undefined>();
  return {
    promise: inner.promise,
    resolve: () => {
      inner.resolve(undefined);
    },
  };
}

export async function sleep(ms: number): Promise<undefined> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(undefined);
    }, ms);
  });
}
