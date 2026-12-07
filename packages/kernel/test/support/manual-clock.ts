import type { Clock } from '../../src/types.ts';
import { deferred } from './deferred.ts';

export interface ManualClock extends Clock {
  monotonic: () => number;
  advance: (ms: number) => Promise<void>;
  setWall: (ms: number) => void;
  pending: () => number;
}

interface Timer {
  readonly due: number;
  readonly fire: () => void;
}

function flush(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

export function manualClock(startWall = 0): ManualClock {
  let wall = startWall;
  let mono = 0;
  const timers: Timer[] = [];

  function remove(timer: Timer): void {
    const index = timers.indexOf(timer);
    if (index >= 0) timers.splice(index, 1);
  }

  function moveTo(target: number): void {
    wall += target - mono;
    mono = target;
  }

  return {
    now: () => wall,
    monotonic: () => mono,
    setWall(ms) {
      wall = ms;
    },
    pending: () => timers.length,
    sleep(ms, options) {
      const signal = options?.signal ?? undefined;
      if (signal?.aborted === true) {
        const rejected = deferred<undefined>();
        rejected.reject(signal.reason);
        return rejected.promise;
      }
      const waiting = deferred<undefined>();
      {
        const onAbort = (): void => {
          remove(timer);
          waiting.reject(signal?.reason);
        };
        const timer: Timer = {
          due: mono + Math.max(0, ms),
          fire() {
            signal?.removeEventListener('abort', onAbort);
            waiting.resolve(undefined);
          },
        };
        timers.push(timer);
        timers.sort((a, b) => a.due - b.due);
        signal?.addEventListener('abort', onAbort, { once: true });
      }
      return waiting.promise;
    },
    async advance(ms) {
      const target = mono + ms;
      await flush();
      for (;;) {
        const next = timers[0];
        if (next === undefined || next.due > target) break;
        timers.shift();
        moveTo(Math.max(mono, next.due));
        next.fire();
        await flush();
      }
      moveTo(target);
      await flush();
    },
  };
}
