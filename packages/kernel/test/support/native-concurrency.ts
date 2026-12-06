import { deferred } from './deferred.ts';

export interface AbortableSlot<Value> {
  readonly size: () => number;
  readonly offer: (item: Value) => void;
  readonly take: (signal: AbortSignal) => Promise<Value>;
}

export function nativeError(message: string): Error {
  return new Error(message);
}

export async function resolvedValue<Value>(value: Value): Promise<Awaited<Value>> {
  return Promise.resolve(value);
}

export async function waitForHostDelay(ms: number): Promise<undefined> {
  const elapsed = deferred<undefined>();
  setTimeout(() => {
    elapsed.resolve(undefined);
  }, ms);
  return elapsed.promise;
}

export function abortableSlot<Value>(): AbortableSlot<Value> {
  const items: Value[] = [];
  return {
    size: (): number => items.length,
    offer(item: Value): void {
      items.push(item);
    },
    async take(signal: AbortSignal): Promise<Value> {
      const taken = deferred<Value>();
      void taken.promise.catch(() => undefined);
      if (signal.aborted) {
        taken.reject(signal.reason);
        return taken.promise;
      }
      const rejectOnAbort = (): void => {
        taken.reject(signal.reason);
      };
      signal.addEventListener('abort', rejectOnAbort, { once: true });
      setImmediate(() => {
        setImmediate(() => {
          signal.removeEventListener('abort', rejectOnAbort);
          if (signal.aborted) {
            taken.reject(signal.reason);
            return;
          }
          const item = items.shift();
          if (item === undefined) {
            taken.reject(nativeError('slot is empty'));
            return;
          }
          taken.resolve(item);
        });
      });
      return taken.promise;
    },
  };
}

export async function withCleanup<Value>(
  body: () => PromiseLike<Value> | Value,
  cleanup: () => PromiseLike<undefined> | undefined,
): Promise<Value> {
  try {
    return await body();
  } finally {
    const cleaning = cleanup();
    if (cleaning !== undefined) await cleaning;
  }
}

export async function recordRejection<Value>(
  pending: PromiseLike<Value>,
  record: (reason: unknown) => void,
): Promise<Value> {
  try {
    return await pending;
  } catch (thrown) {
    record(thrown);
    throw thrown;
  }
}

export async function afterSettled<Value>(
  pending: Promise<Value>,
  record: () => void,
): Promise<Value> {
  const noted = pending.then(
    (value) => {
      record();
      return value;
    },
    (reason: unknown) => {
      record();
      throw reason;
    },
  );
  void noted.catch(() => undefined);
  return noted;
}

export function onResolved<Value>(pending: Promise<Value>, record: (value: Value) => void): void {
  void pending.then(record).catch(() => undefined);
}
