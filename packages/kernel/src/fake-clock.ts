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
  monotonic(): number;
  advance(ms: number): Promise<void>;
  set(time: number): Promise<void>;
  readonly pending: readonly number[];
}

interface Timer {
  readonly at: number;
  readonly wake: () => void;
}

declare const setImmediate: ((callback: () => void) => unknown) | undefined;

const immediate = typeof setImmediate === 'function' ? setImmediate : undefined;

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
    set: (next) => moveTo(toMillis(next, 'set')),
    get pending() {
      return timers.map((timer) => timer.at);
    },
  };
}
