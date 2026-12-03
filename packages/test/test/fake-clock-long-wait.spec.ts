/*
# Feature: fakeClock long wait (packages/test, src/fake-clock.ts)

@test @clock @EA-06
Feature: test/fake-clock-long-wait
  As an author of ops tested on `fakeClock({ sleep: 'real' })`
  I want a wait above the limit of one host timer to last as long as I asked
  So that a long delay or deadline in a test never ends after a few milliseconds.

  Source: #934. The real mode of the fake clock waits as the default clock does since #927 (EA-06, PC-042).
  Notation: L is 2147483647, the longest delay one host timer holds.
  "A real-mode clock" is `fakeClock({ now: 7, sleep: 'real' })`.
  The host timers and the monotonic reading (`performance.now`) are replaced by ones the spec controls.
  A timer fires on time when the reading has advanced by exactly its delay. "At elapsed x" means the reading is x ms after the start of the case.
  No `@B-` tag applies, because no ledger row covers a wait above the limit.

  # ------------------------------------------------------------ parts of a long wait

  @PC-029 @PC-042
  Scenario: [FW-01] a real wait one millisecond above the limit takes two timers
    Given a sleep of L + 1 on a real-mode clock
    When the first host timer, of L, fires on time
    Then the sleep is still pending and one timer of 1 is armed
    And `now()` is still 7 and `pending` is empty
    When that timer fires on time
    Then the sleep resolves and no timer is left

  @PC-042
  Scenario: [FW-02] the parts of a long wait run one after the other
    Given a sleep of 2 × L + 5 on a real-mode clock, with timers on time
    Then the timers armed are L, L and 5, and never two are live at once
    And a sleep of L + 0.5 arms L and then 1

  @PC-042
  Scenario: [FW-03] [regression] a wait of exactly the limit takes one timer
    Given a sleep of L on a real-mode clock
    Then one timer of L is armed, and the sleep resolves when it fires

  @DL-66
  Scenario: [FW-04] [regression] a short, zero, negative or not-a-number wait takes one timer
    Given a sleep of 250, of 0, of -5 or of NaN on a real-mode clock, as owner decision Q5b (#269) treats them
    Then exactly one timer is armed, of 250, 0, 0 and 0 in that order
    And the sleep resolves when it fires

  # ------------------------------------------------------------ the abort signal

  @PC-010 @PC-042
  Scenario: [FW-05] a wait without a reachable end lasts until its signal aborts
    Given a sleep of Infinity, or of Number.MAX_VALUE, on a real-mode clock with a signal
    And the abort listeners of the signal are counted while the first timer is live
    When three timers have fired on time
    Then the sleep is still pending and every armed timer was L
    And after each of them the signal holds as many abort listeners as at the first count, which is at least one
    When the signal aborts
    Then the sleep rejects with the reason, the live timer is cleared and no abort listener stays on the signal

  @PC-010
  Scenario: [FW-06] an abort during a later part ends the wait
    Given a sleep of 2 × L + 5 on a real-mode clock with a signal
    When the first timer has fired on time and the signal aborts
    Then the sleep rejects with the reason and the second timer is cleared
    And no further timer is armed and no abort listener stays on the signal

  @PC-010 @DL-25
  Scenario: [FW-07] [regression] a long wait on an aborted signal arms no timer
    Given a signal that is already aborted
    When a sleep of L + 1 on a real-mode clock gets that signal
    Then it rejects with the reason and no timer is armed

  # ------------------------------------------------------------ the monotonic reading

  @PC-029
  Scenario: [FW-08] a late timer ends a wait whose end has passed
    Given a sleep of L + 10 on a real-mode clock
    When the first timer fires at elapsed L + 60000
    Then the sleep resolves and the only timer armed was one of L

  @PC-029
  Scenario: [FW-09] a late timer orders only what is left
    Given a sleep of 2 × L on a real-mode clock
    When the first timer fires at elapsed L + 100
    Then the sleep is still pending and the second timer is L - 100
    And the sleep resolves when that timer fires on time

  @PC-029
  Scenario: [FW-10] an early timer does not end the wait early
    Given a sleep of L + 1 on a real-mode clock
    When the first timer fires at elapsed L - 0.5
    Then the sleep is still pending and the second timer is 2

  # ------------------------------------------------------------ through a run, and the virtual mode

  @EA-06
  Scenario: [FW-11] a deadline above the limit on a real-mode clock is not reached by the first timer
    Given `timeout(op, L + 10)` over an op that waits for its signal, run with a real-mode clock as the clock of the run
    When the first timer, of L, fires on time
    Then the op is not aborted and a timer of 10 is armed
    When that timer fires on time
    Then the run ends with TimeoutLimitError

  @DL-66
  Scenario: [FW-12] [regression] a virtual wait above the limit arms no host timer
    Given a sleep of L + 1 on `fakeClock({ now: 7 })`
    Then no host timer is armed, `pending` holds L + 8 and the sleep is still pending

Unit tests are generated from this BDD description.
*/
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
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, 1]);
    expect(clock.now()).toBe(NOW);
    expect(clock.pending).toEqual([]);
    await host.fireOnTime();
    await expectResolved(sleep);
    expect(host.live()).toBe(0);
  });

  it('[FW-02] the parts of a long wait run one after the other', async () => {
    const host = useHost();
    const clock = realClock();
    const sleep = sleeping(clock, 2 * LIMIT + 5);
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(host.delays()).toEqual([LIMIT, LIMIT]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    expect(host.delays()).toEqual([LIMIT, LIMIT, 5]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    await expectResolved(sleep);

    const before = host.delays().length;
    const fraction = sleeping(clock, LIMIT + 0.5);
    await host.fireOnTime();
    expect(host.delays().slice(before)).toEqual([LIMIT, 1]);
    await host.fireOnTime();
    await expectResolved(fraction);
  });

  it('[FW-03] [regression] a wait of exactly the limit takes one timer', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), LIMIT);
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    await expectResolved(sleep);
    expect(host.delays()).toEqual([LIMIT]);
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
      expect(host.delays()).toEqual([delay]);
      await host.fireOnTime();
      await expectResolved(sleep);
      expect(host.delays()).toEqual([delay]);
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
      expect(host.delays()).toEqual([LIMIT, LIMIT, LIMIT, LIMIT]);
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
    expect(host.states()).toEqual(['fired', 'cleared']);
    await expect(sleep.pending).rejects.toBe(reason);
    expect(host.delays()).toEqual([LIMIT, LIMIT]);
    expect(abortListeners(controller.signal)).toBe(0);
  });

  it('[FW-07] [regression] a long wait on an aborted signal arms no timer', async () => {
    const host = useHost();
    const reason = new Error('stop');
    const sleep = sleeping(realClock(), LIMIT + 1, AbortSignal.abort(reason));
    await expect(sleep.pending).rejects.toBe(reason);
    expect(host.delays()).toEqual([]);
  });

  it('[FW-08] a late timer ends a wait whose end has passed', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), LIMIT + 10);
    await host.fireAt(LIMIT + LATE);
    await expectResolved(sleep);
    expect(host.delays()).toEqual([LIMIT]);
  });

  it('[FW-09] a late timer orders only what is left', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), 2 * LIMIT);
    await host.fireAt(LIMIT + 100);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, LIMIT - 100]);
    await host.fireOnTime();
    await expectResolved(sleep);
  });

  it('[FW-10] an early timer does not end the wait early', async () => {
    const host = useHost();
    const sleep = sleeping(realClock(), LIMIT + 1);
    await host.fireAt(LIMIT - 0.5);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, 2]);
  });

  it('[FW-11] a deadline above the limit on a real-mode clock is not reached by the first timer', async () => {
    const host = useHost();
    const waiting = waitingForAbort();
    const pending = early(run(timeout(waiting.target, LIMIT + 10), {}, { clock: realClock() }));
    await drain();
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(waiting.isAborted()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, 10]);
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
    expect(host.delays()).toEqual([]);
    expect(clock.pending).toEqual([LIMIT + 1 + NOW]);
    expect(sleep.isDone()).toBe(false);
  });
});
