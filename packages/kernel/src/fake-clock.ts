import { isNonNegativeFinite } from './guards.ts';
import { panic } from './panic.ts';
import { DEFAULT_CLOCK } from './clock.ts';
import type { Clock, SleepOptions } from './types.ts';

/**
 * The time, in epoch milliseconds, that `fakeClock` starts at when the options have no `now`.
 * @see https://better-effect.dev/api/test/DEFAULT_FAKE_CLOCK_START
 */
export const DEFAULT_FAKE_CLOCK_START = 0;

/**
 * The options of `fakeClock`: the start time, and whether its sleeps are virtual or real.
 * @see https://better-effect.dev/api/test/FakeClockOptions
 */
export interface FakeClockOptions {
  readonly now?: number;
  readonly sleep?: 'virtual' | 'real';
}

/**
 * A clock for tests: its wall time stands still until the test moves it.
 * @see https://better-effect.dev/api/test/FakeClock
 */
export interface FakeClock extends Clock {
  readonly monotonic: () => number;
  readonly advance: (ms: number) => Promise<void>;
  readonly setTime: (time: number) => Promise<void>;
  readonly pending: () => number[];
}

interface Timer {
  readonly at: number;
  readonly wake: () => void;
}

declare const setImmediate: ((callback: () => void) => unknown) | undefined;

const immediate = typeof setImmediate === 'function' ? setImmediate : undefined;

function onNextSettle(callback: () => void): void {
  if (immediate !== undefined) {
    immediate(callback);
    return;
  }
  const { port1, port2 } = new MessageChannel();
  port1.addEventListener(
    'message',
    () => {
      port1.close();
      port2.close();
      callback();
    },
    { once: true },
  );
  port1.start();
  port2.postMessage(undefined);
}

// eslint-disable-next-line @typescript-eslint/promise-function-async -- return the host turn directly so each timer settles before the next wake
function settle(): Promise<void> {
  return new Promise((resolve) => {
    onNextSettle(resolve);
  });
}

function toMillis(time: number, what: string): number {
  if (!Number.isFinite(time)) {
    return panic(new RangeError(`${what}: expected a finite time, got ${String(time)}`));
  }
  return time;
}

function insertTimer(timers: readonly Timer[], timer: Timer): Timer[] {
  const index = timers.findIndex((other) => other.at > timer.at);
  if (index < 0) {
    return [...timers, timer];
  }
  return [...timers.slice(0, index), timer, ...timers.slice(index)];
}

async function abortableWait(
  signal: AbortSignal | null | undefined,
  arm: (wake: () => void) => () => void,
): Promise<void> {
  signal?.throwIfAborted();
  const aborted = await new Promise<boolean>((resolve) => {
    const onAbort = (): void => {
      disarm();
      resolve(true);
    };
    const disarm = arm(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    });
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  if (aborted) {
    signal?.throwIfAborted();
  }
}

// eslint-disable-next-line @typescript-eslint/promise-function-async -- forward the wait promise without another microtask
function zeroSleep(signal: AbortSignal | null | undefined): Promise<void> {
  return abortableWait(signal, (wake) => {
    onNextSettle(wake);
    return () => undefined;
  });
}

/**
 * Makes a `FakeClock` with virtual sleeps, which wake when the test moves the time, or with real sleeps.
 * @see https://better-effect.dev/api/test/fakeClock
 */
export function fakeClock(options: FakeClockOptions = {}): FakeClock {
  const real = options.sleep === 'real';
  let time = toMillis(options.now ?? DEFAULT_FAKE_CLOCK_START, 'fakeClock');
  let monotonicTime = 0;
  const realStart = performance.now();
  let timers: Timer[] = [];

  // eslint-disable-next-line @typescript-eslint/promise-function-async -- forward the wait promise without another microtask
  function virtualSleep(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
    return abortableWait(signal, (wake) => {
      const timer: Timer = { at: time + ms, wake };
      timers = insertTimer(timers, timer);
      return () => {
        timers = timers.filter((other) => other !== timer);
      };
    });
  }

  // eslint-disable-next-line @typescript-eslint/promise-function-async -- forward the clock promise without another microtask
  function sleep(ms: number, sleepOptions?: SleepOptions): Promise<void> {
    if (!real && ms === 0) {
      return zeroSleep(sleepOptions?.signal);
    }
    if (real || !(ms > 0)) {
      return DEFAULT_CLOCK.sleep(ms > 0 ? ms : 0, sleepOptions);
    }
    return virtualSleep(ms, sleepOptions?.signal);
  }

  async function moveTo(target: number): Promise<void> {
    if (!real && target >= time) {
      for (let next = timers[0]; next !== undefined && next.at <= target; next = timers[0]) {
        timers = timers.slice(1);
        if (next.at > time) {
          monotonicTime += next.at - time;
          time = next.at;
        }
        next.wake();
        await settle();
      }
      monotonicTime += Math.max(0, target - time);
    }
    time = target;
    await settle();
  }

  // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid durations must throw synchronously
  function advance(ms: number): Promise<void> {
    if (!isNonNegativeFinite(ms)) {
      return panic(new RangeError(`advance: invalid duration ${String(ms)}`));
    }
    return moveTo(time + ms);
  }

  return {
    now: () => time,
    sleep,
    monotonic: () => (real ? performance.now() - realStart : monotonicTime),
    advance,
    // eslint-disable-next-line @typescript-eslint/promise-function-async -- invalid times must throw synchronously
    setTime: (next) => moveTo(toMillis(next, 'setTime')),
    pending: () => timers.map((timer) => timer.at),
  };
}
