// The clock contract: one list of cases that every Clock implementation passes. Test code only; frozen once committed.
import { op } from '@better-effect/core';
import type { Clock, RunContext } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { early, watch } from './async.ts';

export interface ClockDriver {
  readonly name: string;
  /** The run context that selects the implementation. Called once at the start of each case. */
  readonly context: () => RunContext;
  /** Lets the given time pass on the clock under test. */
  readonly pass: (ms: number) => Promise<void>;
  /** Gives already woken work a chance to finish. */
  readonly idle: () => Promise<void>;
}

type SeenClock = Pick<Clock, 'now' | 'sleep'>;

const TIMER_SLACK_MS = 5;

/** A microtask checkpoint: no timer and no `setImmediate`, so no macrotask runs. */
export async function microtasks(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await Promise.resolve();
  }
}

/** A wait on a host timer, which never moves a fake clock. */
export function hostTimerTurn(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, TIMER_SLACK_MS);
  });
}

const view = op('clock-view')(async (ctx) =>
  Promise.resolve<SeenClock>({
    now: () => ctx.now(),
    sleep: (ms, options) => ctx.sleep(ms, options),
  }),
);

/** The clock as an op sees it, which is the only public way to the default clock. */
async function clockSeenBy(context: RunContext): Promise<SeenClock> {
  const seen = await view({}, context);
  if (seen.kind !== 'ok') throw new Error(`clock-view settled ${seen.kind}`);
  return seen.value;
}

/** A sleep with its outcome: the text 'resolved', or the rejection reason itself. */
export function observe(sleeping: Promise<void>) {
  const outcome: Promise<unknown> = sleeping.then(
    () => 'resolved',
    (reason: unknown) => reason,
  );
  return { outcome, isDone: watch(outcome).isDone };
}

/** Runs the synchronous `act` and records the host timers it started and cleared. */
function recordHostTimers<T>(act: () => T) {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const started: unknown[] = [];
  const cleared: unknown[] = [];
  globalThis.setTimeout = ((handler: () => void, ms?: number) => {
    const handle = realSet(handler, ms);
    started.push(handle);
    return handle;
  }) as typeof setTimeout;
  globalThis.clearTimeout = (handle: Parameters<typeof clearTimeout>[0]) => {
    cleared.push(handle);
    realClear(handle);
  };
  try {
    return { result: act(), started, cleared };
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
  }
}

export function clockContract(driver: ClockDriver): void {
  const title = (scenarioNumber: number, behaviour: string): string =>
    `[clock-contract:${String(scenarioNumber)}] ${driver.name}: ${behaviour}`;

  describe(`clock contract: ${driver.name}`, () => {
    it(title(1, 'now() grows by the time that passed'), async () => {
      const clock = await clockSeenBy(driver.context());
      const first = clock.now();
      await driver.pass(50);
      expect(Number.isFinite(first)).toBe(true);
      expect(clock.now() - first).toBeGreaterThanOrEqual(45);
    });

    it(title(2, 'sleep(ms) resolves only once ms have passed'), async () => {
      const clock = await clockSeenBy(driver.context());
      const sleeping = observe(clock.sleep(100));
      await driver.pass(40);
      expect(sleeping.isDone()).toBe(false);
      await driver.pass(80);
      await driver.idle();
      expect(sleeping.isDone()).toBe(true);
      expect(await sleeping.outcome).toBe('resolved');
    });

    it(
      title(3, 'a sleep of 100 ms or 0 ms with an aborted signal rejects at once with its reason'),
      async () => {
        const clock = await clockSeenBy(driver.context());
        const controller = new AbortController();
        const reason = new Error('stopped before');
        controller.abort(reason);
        const long = observe(clock.sleep(100, { signal: controller.signal }));
        const zero = observe(clock.sleep(0, { signal: controller.signal }));
        await microtasks();
        expect([long.isDone(), zero.isDone()]).toEqual([true, true]);
        expect(await long.outcome).toBe(reason);
        expect(await zero.outcome).toBe(reason);
      },
    );

    it(title(4, 'a sleep aborted while waiting rejects with the reason'), async () => {
      const clock = await clockSeenBy(driver.context());
      const controller = new AbortController();
      const reason = new Error('stopped while waiting');
      const sleeping = early(clock.sleep(100, { signal: controller.signal }));
      await driver.pass(20);
      controller.abort(reason);
      await driver.pass(100);
      await expect(sleeping).rejects.toBe(reason);
    });

    it(
      title(
        5,
        'sleep of 0, a negative or NaN ms resolves on the next host timer turn while the clock stands still',
      ),
      async () => {
        const clock = await clockSeenBy(driver.context());
        const sleeps = [0, -5, Number.NaN].map((ms) => observe(clock.sleep(ms)));
        await microtasks();
        expect(sleeps.map((sleeping) => sleeping.isDone())).toEqual([false, false, false]);
        await hostTimerTurn();
        expect(sleeps.map((sleeping) => sleeping.isDone())).toEqual([true, true, true]);
        const outcomes = await Promise.all(sleeps.map((sleeping) => sleeping.outcome));
        expect(outcomes).toEqual(['resolved', 'resolved', 'resolved']);
      },
    );

    it(title(6, 'a zero sleep aborted before its timer turn rejects with the reason'), async () => {
      const clock = await clockSeenBy(driver.context());
      const controller = new AbortController();
      const reason = new Error('stopped before the timer turn');
      const {
        result: sleeping,
        started,
        cleared,
      } = recordHostTimers(() => {
        const zero = observe(clock.sleep(0, { signal: controller.signal }));
        controller.abort(reason);
        return zero;
      });
      expect(started).toHaveLength(1);
      expect(cleared).toContain(started[0]);
      await hostTimerTurn();
      expect(sleeping.isDone()).toBe(true);
      expect(await sleeping.outcome).toBe(reason);
    });
  });
}
