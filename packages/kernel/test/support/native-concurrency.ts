import { deferred } from './deferred.ts';
import { settledProbe } from './unhandled.ts';
import { panic } from '../../src/panic.ts';

export interface AbortableSlot<Value> {
  readonly size: () => number;
  readonly offer: (item: Value) => void;
  readonly take: (signal: AbortSignal) => Promise<Value>;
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
      settledProbe(taken.promise);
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
            taken.reject(new Error('slot is empty'));
            return;
          }
          taken.resolve(item);
        });
      });
      return taken.promise;
    },
  };
}

export async function recordRejection<Value>(
  pending: PromiseLike<Value>,
  record: (reason: unknown) => void,
): Promise<Value> {
  try {
    return await pending;
  } catch (error) {
    record(error);
    return panic(error);
  }
}

export async function afterSettled<Value>(
  pending: Promise<Value>,
  record: () => void,
): Promise<Value> {
  const note = async (): Promise<Value> => {
    try {
      return await pending;
    } finally {
      record();
    }
  };
  const noted = note();
  settledProbe(noted);
  return noted;
}

export function onResolved<Value>(pending: Promise<Value>, record: (value: Value) => void): void {
  const recordValue = async (): Promise<void> => {
    record(await pending);
  };
  settledProbe(recordValue());
}
