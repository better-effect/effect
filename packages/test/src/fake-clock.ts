// fakeClock: a controllable Clock for tests. Virtual mode waits for advance/set; real mode pins now().
/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons are arbitrary values by design */
import type { Clock, SleepOptions } from '@better-effect/core';

/** Default start reading of a fake clock: the Unix epoch. */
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

const immediate: unknown = Reflect.get(globalThis, 'setImmediate');

/** Lets continuations of woken code run until they reach their next await on a macrotask. */
function settle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof immediate === 'function') {
      Reflect.apply(immediate, globalThis, [resolve]);
    } else {
      setTimeout(resolve, 0);
    }
  });
}

function toMillis(time: number, what: string): number {
  if (!Number.isFinite(time))
    throw new RangeError(`${what}: expected a finite time, got ${String(time)}`);
  return time;
}

export function fakeClock(options: FakeClockOptions = {}): FakeClock {
  const real = options.sleep === 'real';
  let time = toMillis(options.now ?? DEFAULT_FAKE_CLOCK_START, 'fakeClock');
  let mono = 0;
  const realStart = performance.now();
  let timers: Timer[] = [];

  function sleep(ms: number, sleepOptions?: SleepOptions): Promise<void> {
    const signal = sleepOptions?.signal;
    if (signal?.aborted === true) return Promise.reject(signal.reason);
    return new Promise<void>((resolve, reject) => {
      let release: () => void = () => {};
      const onAbort = (): void => {
        release();
        reject(signal?.reason);
      };
      const finish = (): void => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      // Q5b, DL-66: like setTimeout, a duration of 0, below 0 or NaN waits one host timer turn, never a virtual move.
      if (real || !(ms > 0)) {
        const handle = setTimeout(finish, ms > 0 ? ms : 0);
        release = () => {
          clearTimeout(handle);
        };
      } else {
        const timer: Timer = { at: time + ms, wake: finish };
        // Stable insert: equal deadlines keep registration order.
        const index = timers.findIndex((other) => other.at > timer.at);
        timers =
          index < 0
            ? [...timers, timer]
            : [...timers.slice(0, index), timer, ...timers.slice(index)];
        release = () => {
          timers = timers.filter((other) => other !== timer);
        };
      }
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }

  async function moveTo(target: number): Promise<void> {
    if (!real && target >= time) {
      for (let next = timers[0]; next !== undefined && next.at <= target; next = timers[0]) {
        timers = timers.slice(1);
        if (next.at > time) {
          mono += next.at - time;
          time = next.at;
        }
        next.wake();
        await settle();
      }
      mono += Math.max(0, target - time);
    }
    time = target;
    await settle();
  }

  return {
    now: () => time,
    sleep,
    monotonic: () => (real ? performance.now() - realStart : mono),
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0)
        throw new RangeError(`advance: invalid duration ${String(ms)}`);
      return moveTo(time + ms);
    },
    set(next) {
      return moveTo(toMillis(next, 'set'));
    },
    get pending() {
      return timers.map((timer) => timer.at);
    },
  };
}
