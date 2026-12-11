import { panic } from '../../src/panic.ts';

export const HOST_START = 5_000;

export const DRAIN_TURNS = 50;

export interface ArmedTimer {
  readonly delay: number;
  readonly armedAt: number;
  readonly callback: () => void;
  state: 'live' | 'fired' | 'cleared';
}

export interface Host {
  readonly timers: readonly ArmedTimer[];
  delays: () => readonly number[];
  live: () => number;
  fireOnTime: () => Promise<void>;
  fireAt: (elapsed: number) => Promise<void>;
  restore: () => void;
}

export async function drain(): Promise<void> {
  for (let turn = 0; turn < DRAIN_TURNS; turn += 1) {
    await Promise.resolve();
  }
}

export function controlledHost(): Host {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers: ArmedTimer[] = [];
  let reading = HOST_START;

  Reflect.set(globalThis, 'setTimeout', (callback: () => void, delay: number) => {
    timers.push({ delay, armedAt: reading, callback, state: 'live' });
    return timers.length - 1;
  });
  globalThis.clearTimeout = (handle: unknown) => {
    const timer = typeof handle === 'number' ? timers[handle] : undefined;
    if (timer?.state === 'live') timer.state = 'cleared';
  };
  Object.defineProperty(performance, 'now', { value: () => reading, configurable: true });

  const newest = (): ArmedTimer => {
    const timer = timers.at(-1);
    if (timer?.state !== 'live') return panic(new Error('no live timer to fire'));
    return timer;
  };
  const fire = async (timer: ArmedTimer, at: number): Promise<void> => {
    reading = at;
    timer.state = 'fired';
    timer.callback();
    await drain();
  };

  return {
    timers,
    delays: () => timers.map((timer) => timer.delay),
    live: () => timers.filter((timer) => timer.state === 'live').length,
    async fireOnTime() {
      const timer = newest();
      await fire(timer, timer.delay > 0 ? timer.armedAt + timer.delay : timer.armedAt);
    },
    async fireAt(elapsed) {
      await fire(newest(), HOST_START + elapsed);
    },
    restore() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
      Reflect.deleteProperty(performance, 'now');
    },
  };
}
