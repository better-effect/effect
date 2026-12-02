// yieldNow: gives the event loop one turn inside a long CPU loop (DL-19).

interface PlatformScheduler {
  yield(): Promise<void>;
}

function isPlatformScheduler(value: unknown): value is PlatformScheduler {
  return (
    typeof value === 'object' && value !== null && typeof Reflect.get(value, 'yield') === 'function'
  );
}

/**
 * Lets the event loop run one turn, so timers, I/O callbacks and an abort can get through a long CPU loop.
 *
 * Uses the platform's `scheduler.yield()` when the runtime has one, otherwise a `setTimeout(callback, 0)`
 * macrotask. Detection happens at each call. It reads no argument and does not check any signal: call
 * `signal.throwIfAborted()` after the await. It is not preemption: code between two calls still runs to the end.
 *
 * Our own code for Effect parity (DL-19), because the built-in `scheduler.yield()` is missing on server runtimes
 * (platform availability differs, PC-034, PC-112).
 *
 * @example
 * for (let index = 0; index < total; index += 1) {
 *   if (index % 1000 === 0) {
 *     await yieldNow();
 *     signal.throwIfAborted();
 *   }
 * }
 */
export async function yieldNow(): Promise<void> {
  const platform: unknown = Reflect.get(globalThis, 'scheduler');
  if (isPlatformScheduler(platform)) {
    await platform.yield();
    return;
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}
