import type { Clock, SleepOptions } from '@better-effect/core';
import { deferred, flush } from './async.ts';

export interface VirtualClock extends Clock {
  advance: (ms: number) => Promise<void>;
  waiting: () => number;
}

interface Timer {
  readonly due: number;
  readonly fire: () => void;
}

export function virtualClock(start = 0): VirtualClock {
  let wall = start;
  const timers: Timer[] = [];

  function remove(timer: Timer): void {
    const index = timers.indexOf(timer);
    if (index >= 0) timers.splice(index, 1);
  }

  return {
    now: () => wall,
    waiting: () => timers.length,
    async sleep(ms: number, options?: SleepOptions): Promise<void> {
      const signal = options?.signal ?? undefined;
      const waiting = deferred<undefined>();
      if (signal?.aborted === true) {
        waiting.reject(signal.reason);
        return waiting.promise;
      }
      const onAbort = (): void => {
        remove(timer);
        waiting.reject(signal?.reason);
      };
      const timer: Timer = {
        due: wall + Math.max(0, ms),
        fire() {
          signal?.removeEventListener('abort', onAbort);
          waiting.resolve(undefined);
        },
      };
      const at = timers.findIndex((other) => other.due > timer.due);
      timers.splice(at < 0 ? timers.length : at, 0, timer);
      signal?.addEventListener('abort', onAbort, { once: true });
      return waiting.promise;
    },
    async advance(ms: number): Promise<void> {
      const target = wall + ms;
      await flush();
      for (;;) {
        const next = timers[0];
        if (next === undefined || next.due > target) break;
        timers.shift();
        wall = Math.max(wall, next.due);
        next.fire();
        await flush();
      }
      wall = target;
      await flush();
    },
  };
}
