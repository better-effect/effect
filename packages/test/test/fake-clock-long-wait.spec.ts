import { getEventListeners } from 'node:events';
import { op, run, timeout, TimeoutLimitError } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { afterEach, describe, expect, it } from '@rstest/core';
import { fakeClock } from '../src/fake-clock.ts';
import type { FakeClock } from '../src/fake-clock.ts';
import { early, untilAborted, watch } from './support/async.ts';
import { controlledHost, drain } from './support/host-timers.ts';
import type { ControlledHost } from './support/host-timers.ts';

/** The longest delay one host timer holds. */
const LIMIT = 2_147_483_647;
/** The fixed `now()` of every clock of these cases. */
const NOW = 7;
/** How late the late timer of FW-08 fires. */
const LATE = 60_000;

let installed: ControlledHost | undefined;

/** Installs the controlled host; call it before the clock is made. */
function useHost(): ControlledHost {
  installed = controlledHost();
  return installed;
}

afterEach(() => {
  installed?.restore();
  installed = undefined;
});

function realClock(): FakeClock {
  return fakeClock({ now: NOW, sleep: 'real' });
}

interface Sleeping {
  readonly pending: Promise<void>;
  readonly isDone: () => boolean;
}

function sleeping(clock: FakeClock, ms: number, signal?: AbortSignal): Sleeping {
  const pending = early(clock.sleep(ms, signal === undefined ? undefined : { signal }));
  return { pending, isDone: watch(pending).isDone };
}

/** The sleep has ended by now, and it resolved: `isDone` alone is also true after a rejection. */
async function expectResolved(sleep: Sleeping): Promise<void> {
  expect(sleep.isDone()).toBe(true);
  await expect(sleep.pending).resolves.toBeUndefined();
}

function abortListeners(signal: AbortSignal): number {
  return getEventListeners(signal, 'abort').length;
}

interface Waiting {
  readonly target: Op<never>;
  /** True once the signal of the op has aborted. */
  isAborted(): boolean;
}

/** An op that waits until its own signal aborts. */
function waitingForAbort(): Waiting {
  let seen: AbortSignal | undefined;
  const target = op('fake-long-wait-abort')<never>((ctx) => {
    seen = ctx.signal;
    return untilAborted(ctx.signal);
  });
  return { target, isAborted: () => seen?.aborted === true };
}

describe('test/fake-clock-long-wait', () => {
  it('[FW-01] a real wait one millisecond above the limit takes two timers', async () => {
    const host = useHost();
    const clock = realClock();
    const sleep = sleeping(clock, LIMIT + 1);
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, 1]);
    expect(clock.now()).toBe(NOW);
    expect(clock.pending).toStrictEqual([]);
    await host.fireOnTime();
    await expectResolved(sleep);
    expect(host.live()).toBe(0);
  });

  it('[FW-02] the parts of a long wait run one after the other', async () => {
    const host = useHost();
    const clock = realClock();
    const sleep = sleeping(clock, 2 * LIMIT + 5);
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT, 5]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    await expectResolved(sleep);

    const before = host.delays().length;
    const fraction = sleeping(clock, LIMIT + 0.5);
    await host.fireOnTime();
    expect(host.delays().slice(before)).toStrictEqual([LIMIT, 1]);
    await host.fireOnTime();
    await expectResolved(fraction);
  });

  it('[FW-03] [regression] a wait of exactly the limit takes one timer', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), LIMIT);
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    await expectResolved(sleep);
    expect(host.delays()).toStrictEqual([LIMIT]);
  });

  it.each([
    [250, 250],
    [0, 0],
    [-5, 0],
    [Number.NaN, 0],
  ])(
    '[FW-04] [regression] a short, zero, negative or not-a-number wait takes one timer: %s arms %s',
    async (ms, delay) => {
      const host = useHost();
      const sleep = sleeping(realClock(), ms);
      expect(host.delays()).toStrictEqual([delay]);
      await host.fireOnTime();
      await expectResolved(sleep);
      expect(host.delays()).toStrictEqual([delay]);
    },
  );

  it.each([Number.POSITIVE_INFINITY, Number.MAX_VALUE])(
    '[FW-05] a wait without a reachable end lasts until its signal aborts: %s',
    async (ms) => {
      const host = useHost();
      const controller = new AbortController();
      const reason = new Error('stop');
      const sleep = sleeping(realClock(), ms, controller.signal);
      const listening = abortListeners(controller.signal);
      expect(listening).toBeGreaterThan(0);
      for (let part = 1; part <= 3; part += 1) {
        await host.fireOnTime();
        expect(abortListeners(controller.signal)).toBe(listening);
      }
      expect(sleep.isDone()).toBe(false);
      expect(host.delays()).toStrictEqual([LIMIT, LIMIT, LIMIT, LIMIT]);
      controller.abort(reason);
      await expect(sleep.pending).rejects.toBe(reason);
      expect(host.live()).toBe(0);
      expect(abortListeners(controller.signal)).toBe(0);
    },
  );

  it('[FW-06] an abort during a later part ends the wait', async () => {
    const host = useHost();
    const controller = new AbortController();
    const reason = new Error('stop');
    const sleep = sleeping(realClock(), 2 * LIMIT + 5, controller.signal);
    await host.fireOnTime();
    controller.abort(reason);
    await drain();
    expect(host.states()).toStrictEqual(['fired', 'cleared']);
    await expect(sleep.pending).rejects.toBe(reason);
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT]);
    expect(abortListeners(controller.signal)).toBe(0);
  });

  it('[FW-07] [regression] a long wait on an aborted signal arms no timer', async () => {
    const host = useHost();
    const reason = new Error('stop');
    const sleep = sleeping(realClock(), LIMIT + 1, AbortSignal.abort(reason));
    await expect(sleep.pending).rejects.toBe(reason);
    expect(host.delays()).toStrictEqual([]);
  });

  it('[FW-08] a late timer ends a wait whose end has passed', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), LIMIT + 10);
    await host.fireAt(LIMIT + LATE);
    await expectResolved(sleep);
    expect(host.delays()).toStrictEqual([LIMIT]);
  });

  it('[FW-09] a late timer orders only what is left', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), 2 * LIMIT);
    await host.fireAt(LIMIT + 100);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, LIMIT - 100]);
    await host.fireOnTime();
    await expectResolved(sleep);
  });

  it('[FW-10] an early timer does not end the wait early', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), LIMIT + 1);
    await host.fireAt(LIMIT - 0.5);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, 2]);
  });

  it('[FW-11] a deadline above the limit on a real-mode clock is not reached by the first timer', async () => {
    const host = useHost();
    const waiting = waitingForAbort();
    const pending = early(run(timeout(waiting.target, LIMIT + 10), {}, { clock: realClock() }));
    await drain();
    expect(host.delays()).toStrictEqual([LIMIT]);
    await host.fireOnTime();
    expect(waiting.isAborted()).toBe(false);
    expect(host.delays()).toStrictEqual([LIMIT, 10]);
    await host.fireOnTime();
    const outcome = await pending;
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' ? outcome.error : undefined).toBeInstanceOf(
      TimeoutLimitError,
    );
  });

  it('[FW-12] [regression] a virtual wait above the limit arms no host timer', async () => {
    const host = useHost();
    const clock = fakeClock({ now: NOW });
    const sleep = sleeping(clock, LIMIT + 1);
    await drain();
    expect(host.delays()).toStrictEqual([]);
    expect(clock.pending).toStrictEqual([LIMIT + 1 + NOW]);
    expect(sleep.isDone()).toBe(false);
  });
});
