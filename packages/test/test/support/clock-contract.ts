import { op, run } from '@better-effect/core';
import type { Clock, RunContext } from '@better-effect/core';
import { describe, expect, it } from '@rstest/core';
import { abortController } from '../../../kernel/test/support/abort-controller.ts';
import { nextTask, trackTimers } from '../../../kernel/test/support/host-timers.ts';
import { throwNow } from '../../../kernel/test/support/ops.ts';
import { early, flush, watch } from './async.ts';

export interface ClockDriver {
  readonly name: string;
  readonly zeroSleepHostTimers: number;
  readonly context: () => RunContext;
  readonly pass: (ms: number) => Promise<void>;
  readonly idle: () => Promise<void>;
}

type SeenClock = Pick<Clock, 'now' | 'sleep'>;

export async function microtasks(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) {
    await Promise.resolve();
  }
}

export const hostTimerTurn = nextTask;

const view = op('clock-view')(async (ctx) =>
  Promise.resolve<SeenClock>({
    now: () => ctx.now(),
    sleep: async (ms, options) => ctx.sleep(ms, options),
  }),
);

async function clockSeenBy(context: RunContext): Promise<SeenClock> {
  const seen = await view({}, context);
  return seen.kind === 'ok' ? seen.value : throwNow(new Error(`clock-view settled ${seen.kind}`));
}

export interface SleepOutcome {
  readonly rejected: boolean;
  readonly reason: unknown;
}

export const RESOLVED: SleepOutcome = { rejected: false, reason: undefined };

export interface ObservedSleep {
  readonly outcome: Promise<SleepOutcome>;
  readonly isDone: () => boolean;
}

async function outcomeOf(sleeping: Promise<void>): Promise<SleepOutcome> {
  const ran = await run(
    op('sleep-outcome')(async () => sleeping),
    {},
  );
  if (ran.kind === 'ok') return RESOLVED;
  return { rejected: true, reason: ran.kind === 'defect' ? ran.defect : ran };
}

export function observe(sleeping: Promise<void>): ObservedSleep {
  return { outcome: outcomeOf(sleeping), isDone: watch(sleeping).isDone };
}

function countHostTimers<T>(act: () => T) {
  const timers = trackTimers();
  try {
    return { result: act(), created: timers.created(), live: timers.live() };
  } finally {
    timers.restore();
  }
}

export function clockContract(driver: ClockDriver): void {
  const title = (scenarioNumber: number, behaviour: string, tag = ''): string =>
    `[clock-contract:${String(scenarioNumber)}]${tag} ${driver.name}: ${behaviour}`;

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
      expect(await sleeping.outcome).toStrictEqual(RESOLVED);
    });

    it(
      title(3, 'a sleep of 100 ms or 0 ms with an aborted signal rejects at once with its reason'),
      async () => {
        const clock = await clockSeenBy(driver.context());
        const controller = abortController();
        const reason = new Error('stopped before');
        controller.abort(reason);
        const long = observe(clock.sleep(100, { signal: controller.signal }));
        const zero = observe(clock.sleep(0, { signal: controller.signal }));
        await microtasks();
        expect([long.isDone(), zero.isDone()]).toStrictEqual([true, true]);
        const [longOutcome, zeroOutcome] = await Promise.all([long.outcome, zero.outcome]);
        expect([longOutcome.rejected, zeroOutcome.rejected]).toStrictEqual([true, true]);
        expect(longOutcome.reason).toBe(reason);
        expect(zeroOutcome.reason).toBe(reason);
      },
    );

    it(title(4, 'a sleep aborted while waiting rejects with the reason'), async () => {
      const clock = await clockSeenBy(driver.context());
      const controller = abortController();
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
        'sleep of 0, a negative or NaN ms resolves on the next host turn while the clock stands still',
        ' [regression]',
      ),
      async () => {
        const clock = await clockSeenBy(driver.context());
        const sleeps = [0, -5, Number.NaN].map((ms) => observe(clock.sleep(ms)));
        await microtasks();
        expect(sleeps.map((sleeping) => sleeping.isDone())).toStrictEqual([false, false, false]);
        await hostTimerTurn();
        await flush();
        expect(sleeps.map((sleeping) => sleeping.isDone())).toStrictEqual([true, true, true]);
        const outcomes = await Promise.all(sleeps.map(async (sleeping) => sleeping.outcome));
        expect(outcomes).toStrictEqual([RESOLVED, RESOLVED, RESOLVED]);
      },
    );

    const zeroSleepTag = driver.zeroSleepHostTimers === 0 ? '' : ' [regression]';
    it(
      title(6, 'a zero sleep aborted before its host turn rejects with the reason', zeroSleepTag),
      async () => {
        const clock = await clockSeenBy(driver.context());
        const controller = abortController();
        const reason = new Error('stopped before the timer turn');
        const {
          result: sleeping,
          created,
          live,
        } = countHostTimers(() => {
          const zero = observe(clock.sleep(0, { signal: controller.signal }));
          controller.abort(reason);
          return zero;
        });
        expect(created).toBe(driver.zeroSleepHostTimers);
        expect(live).toBe(0);
        await hostTimerTurn();
        expect(sleeping.isDone()).toBe(true);
        const outcome = await sleeping.outcome;
        expect(outcome.rejected).toBe(true);
        expect(outcome.reason).toBe(reason);
      },
    );
  });
}
