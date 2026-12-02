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
 * Uses `scheduler.yield()` when the runtime has one (checked at each call), else a `setTimeout(callback, 0)`
 * macrotask. It takes no argument and checks no signal: call `signal.throwIfAborted()` after the await.
 * It is not preemption. Our own code for Effect parity (DL-19): the built-in is missing on server runtimes
 * (platform availability differs, PC-034, PC-112).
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
