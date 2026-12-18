import { isNonNegativeFinite } from './guards.ts';
import { panic } from './panic.ts';
import { DEFAULT_CLOCK } from './clock.ts';
import type { Clock, SleepOptions } from './types.ts';

export const DEFAULT_FAKE_CLOCK_START = 0;

export interface FakeClockOptions {
  readonly now?: number;
  readonly sleep?: 'virtual' | 'real';
}

export interface FakeClock extends Clock {
  readonly monotonic: () => number;
  readonly advance: (ms: number) => Promise<void>;
  readonly setTime: (time: number) => Promise<void>;
  readonly pending: readonly number[];
}

interface Timer {
  readonly at: number;
  readonly wake: () => void;
}

declare const setImmediate: ((callback: () => void) => unknown) | undefined;

const immediate = typeof setImmediate === 'function' ? setImmediate : undefined;

// eslint-disable-next-line @typescript-eslint/promise-function-async -- return the host turn directly so each timer settles before the next wake
function settle(): Promise<void> {
  return new Promise((resolve) => {
    if (immediate !== undefined) {
      immediate(resolve);
    } else {
      setTimeout(resolve, 0);
    }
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

export function fakeClock(options: FakeClockOptions = {}): FakeClock {
  const real = options.sleep === 'real';
  let time = toMillis(options.now ?? DEFAULT_FAKE_CLOCK_START, 'fakeClock');
  let monotonicTime = 0;
  const realStart = performance.now();
  let timers: Timer[] = [];

  async function virtualSleep(ms: number, signal: AbortSignal | null | undefined): Promise<void> {
    signal?.throwIfAborted();
    const aborted = await new Promise<boolean>((resolve) => {
      const onAbort = (): void => {
        timers = timers.filter((other) => other !== timer);
        resolve(true);
      };
      const timer: Timer = {
        at: time + ms,
        wake: () => {
          signal?.removeEventListener('abort', onAbort);
          resolve(false);
        },
      };
      timers = insertTimer(timers, timer);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    if (aborted) {
      signal?.throwIfAborted();
    }
  }

  // eslint-disable-next-line @typescript-eslint/promise-function-async -- forward the clock promise without another microtask
  function sleep(ms: number, sleepOptions?: SleepOptions): Promise<void> {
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
    get pending() {
      return timers.map((timer) => timer.at);
    },
  };
}
