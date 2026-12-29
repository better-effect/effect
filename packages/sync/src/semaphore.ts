import { notImplemented } from '@better-effect/kernel';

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

/** Makes a semaphore with the given number of permits. @see https://better-effect.dev/api/sync/semaphore */
export const semaphore: (capacity: number) => Semaphore = notImplemented;
