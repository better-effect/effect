// A host whose timers and monotonic reading the case controls. Test code only; frozen once committed.

/** The monotonic reading at the start of every case; not 0, so a reading is never an elapsed time by accident. */
const START_READING = 5_000;
/** Microtask turns that let a settled timer travel through the code that awaits it. */
const DRAIN_TURNS = 50;

export type TimerState = 'live' | 'fired' | 'cleared';

interface ArmedTimer {
  readonly delay: number;
  readonly armedAt: number;
  readonly callback: () => void;
  state: TimerState;
}

export interface ControlledHost {
  /** The delay of every timer, in the order they were armed. */
  delays: () => readonly number[];
  /** The state of every timer, in the order they were armed. */
  states: () => readonly TimerState[];
  /** How many timers are armed and neither fired nor cleared. */
  live: () => number;
  /** Fires the newest timer after the reading has advanced by exactly its delay. */
  fireOnTime: () => Promise<void>;
  /** Fires the newest timer at `elapsed` ms after the start of the case. */
  fireAt: (elapsed: number) => Promise<void>;
  /** Puts the host timers and the monotonic reading back. */
  restore: () => void;
}

/** Lets pending continuations run with microtasks only: the host timers are replaced. */
export async function drain(): Promise<void> {
  for (let turn = 0; turn < DRAIN_TURNS; turn += 1) {
    await Promise.resolve();
  }
}

/** Replaces the host timers by a recorder that schedules nothing, and the monotonic reading by one the case sets. */
export function controlledHost(): ControlledHost {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers: ArmedTimer[] = [];
  let reading = START_READING;

  globalThis.setTimeout = ((callback: () => void, delay: number) => {
    timers.push({ delay, armedAt: reading, callback, state: 'live' });
    return timers.length - 1;
  }) as unknown as typeof setTimeout;
  globalThis.clearTimeout = (handle: unknown) => {
    const timer = typeof handle === 'number' ? timers[handle] : undefined;
    if (timer?.state === 'live') timer.state = 'cleared';
  };
  Object.defineProperty(performance, 'now', { value: () => reading, configurable: true });

  const newest = (): ArmedTimer => {
    const timer = timers.at(-1);
    if (timer?.state !== 'live') throw new Error('no live timer to fire');
    return timer;
  };
  const fire = async (timer: ArmedTimer, at: number): Promise<void> => {
    reading = at;
    timer.state = 'fired';
    timer.callback();
    await drain();
  };

  return {
    delays: () => timers.map((timer) => timer.delay),
    states: () => timers.map((timer) => timer.state),
    live: () => timers.filter((timer) => timer.state === 'live').length,
    fireOnTime() {
      const timer = newest();
      // A delay that is not above 0 (or NaN) must not move the reading.
      return fire(timer, timer.delay > 0 ? timer.armedAt + timer.delay : timer.armedAt);
    },
    fireAt: (elapsed) => fire(newest(), START_READING + elapsed),
    restore() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
      Reflect.deleteProperty(performance, 'now');
    },
  };
}
