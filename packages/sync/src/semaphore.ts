import { panic } from '@better-effect/kernel';
import { isPositiveSafeInteger } from '@better-effect/kernel/guards';
import { onAborted } from '@better-effect/kernel/internal';

/** The options of `Semaphore.acquire`. @see https://better-effect.dev/api/sync/AcquireOptions */
export interface AcquireOptions {
  readonly permits?: number;
  readonly signal?: AbortSignal;
}

/** Permits held as one unit, given back together when the `using` block ends. @see https://better-effect.dev/api/sync/Permit */
export interface Permit extends Disposable {
  readonly permits: number;
}

/** Shares a number of permits and serves waiting callers in arrival order. @see https://better-effect.dev/api/sync/Semaphore */
export interface Semaphore {
  readonly acquire: (options?: AcquireOptions) => Promise<Permit>;
  readonly available: number;
  readonly resize: (capacity: number) => void;
}

/** The number of permits that `acquire` takes when the caller gives none. @see https://better-effect.dev/api/sync/DEFAULT_PERMITS */
export const DEFAULT_PERMITS = 1;

interface Waiter {
  readonly permits: number;
  readonly settle: (granted: boolean) => void;
}

function checkCount(value: unknown, argument: string): void {
  if (isPositiveSafeInteger(value)) return;
  panic(new RangeError(`semaphore: ${argument} must be a positive integer, got ${String(value)}`));
}

function checkPermits(permits: number, capacity: number): void {
  checkCount(permits, 'permits');
  if (permits <= capacity) return;
  panic(
    new RangeError(
      `semaphore: permits must not exceed the capacity ${String(capacity)}, got ${String(permits)}`,
    ),
  );
}

/** Makes a semaphore with the given number of permits. @see https://better-effect.dev/api/sync/semaphore */
export function semaphore(capacity: number): Semaphore {
  checkCount(capacity, 'capacity');
  let limit = capacity;
  let held = 0;
  const waiting: Waiter[] = [];

  function admit(): void {
    let next = waiting[0];
    while (next !== undefined && held + next.permits <= limit) {
      waiting.shift();
      held += next.permits;
      next.settle(true);
      next = waiting[0];
    }
  }

  function giveBack(permits: number): void {
    held -= permits;
    admit();
  }

  function leave(waiter: Waiter): void {
    const at = waiting.indexOf(waiter);
    if (at === -1) return;
    waiting.splice(at, 1);
    waiter.settle(false);
    admit();
  }

  function permitOf(permits: number): Permit {
    let returned = false;
    return Object.freeze({
      permits,
      [Symbol.dispose]: () => {
        if (returned) return;
        returned = true;
        giveBack(permits);
      },
    });
  }

  async function waitForPermit(permits: number, signal: AbortSignal | undefined): Promise<Permit> {
    const { promise, resolve } = Promise.withResolvers<boolean>();
    const waiter: Waiter = { permits, settle: resolve };
    const stop = onAborted(signal, () => {
      leave(waiter);
    });
    signal?.throwIfAborted();
    waiting.push(waiter);
    admit();
    const granted = await promise;
    stop();
    if (signal?.aborted !== true) return permitOf(permits);
    if (granted) giveBack(permits);
    return panic(signal.reason);
  }

  async function acquire(options?: AcquireOptions): Promise<Permit> {
    const permits = options?.permits ?? DEFAULT_PERMITS;
    const signal = options?.signal;
    checkPermits(permits, limit);
    return waitForPermit(permits, signal);
  }

  return Object.freeze({
    acquire,
    get available() {
      return Math.max(0, limit - held);
    },
    resize: (next: number) => {
      checkCount(next, 'capacity');
      limit = next;
      admit();
    },
  });
}
