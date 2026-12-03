/*
@core @clock
Feature: core/clock-long-wait
  As an author of ops that run on the default clock
  I want a wait above the limit of one host timer to last as long as I asked
  so that a long delay, deadline or Retry-After hint never ends after a few milliseconds.

  Notation: L is 2147483647, the longest delay one host timer holds.
  The host timers and the monotonic reading (`performance.now`) are replaced by ones the spec controls.
  A timer fires on time when the reading has advanced by exactly its delay. "At elapsed x" means the reading is x ms after the start of the wait.
  No `@B-` tag applies, because no ledger row covers a wait above the limit.

  # ------------------------------------------------------------ parts of a long wait

  @S-core-30 @PC-042
  Scenario: [LW-01] a wait one millisecond above the limit takes two timers
    Given a body that sleeps L + 1 on the default clock
    When the first host timer, of L, fires on time
    Then the sleep is still pending and one timer of 1 is armed
    When that timer fires on time
    Then the sleep resolves and no timer is left

  @S-core-30 @PC-042
  Scenario: [LW-02] the parts of a long wait run one after the other
    Given a sleep of 2 × L + 5 with timers on time
    Then the timers armed are L, L and 5, and never two are live at once
    And a sleep of L + 0.5 arms L and then 1

  @PC-042
  Scenario: [LW-03] [regression] a wait of exactly the limit takes one timer
    Given a sleep of L
    Then one timer of L is armed, and the sleep resolves when it fires

  @DL-66
  Scenario: [LW-04] [regression] a short, zero, negative or not-a-number wait reaches the host as given
    Given a sleep of 0, of -5, of NaN or of 250
    Then exactly one timer is armed with that value, and the sleep resolves when it fires

  @S-core-44 @PC-042
  Scenario: [LW-05] a wait without a reachable end lasts until its signal aborts
    Given a sleep of Infinity, or of Number.MAX_VALUE, on a run with a signal
    And the abort listeners of the signal are counted while the first timer is live
    When three timers have fired on time
    Then the sleep is still pending and every armed timer was L
    And after each of them the signal holds as many abort listeners as at the first count
    When the signal aborts
    Then the run ends aborted with the reason, the live timer is cleared and no abort listener stays on the signal

  @S-core-44
  Scenario: [LW-06] an abort during a later part ends the wait
    Given a sleep of 2 × L + 5 on a run with a signal
    And the abort listeners of the signal are counted while the first timer is live
    When the first timer has fired on time
    Then the signal holds as many abort listeners as at the first count
    When the signal aborts
    Then the run ends aborted with the reason and the second timer is cleared
    And no further timer is armed and no abort listener stays on the signal

  @PC-042
  Scenario: [LW-07] [regression] a long wait on an aborted signal arms no timer
    Given a signal that is already aborted
    When a body sleeps L + 1 with that signal
    Then the sleep rejects with the reason and no timer is armed

  @S-core-44
  Scenario: [LW-08] a deadline above the limit is not reached by the first timer
    Given timeout(op, L + 10) over an op that waits for its signal
    When the first timer, of L, fires on time
    Then the op is not aborted and a timer of 10 is armed
    When that timer fires on time
    Then the run ends with TimeoutLimitError

  # ------------------------------------------------------------ the monotonic reading

  @S-core-30 @S-core-44
  Scenario: [LW-09] a late timer ends a wait whose end has passed
    Given a sleep of L + 10
    When the first timer fires at elapsed L + 60000
    Then the sleep resolves and the only timer armed was one of L

  @S-core-30
  Scenario: [LW-09] a late timer orders only what is left
    Given a sleep of 2 × L
    When the first timer fires at elapsed L + 100
    Then the sleep is still pending and the second timer is L - 100
    And the sleep resolves when that timer fires on time

  @S-core-44
  Scenario: [LW-09] a late timer ends a deadline that has passed
    Given timeout(op, L + 10) over an op that waits for its signal
    When the first timer fires at elapsed L + 60000
    Then the run ends with TimeoutLimitError and the only timer armed was one of L

  @S-core-30
  Scenario: [LW-10] an early timer does not end the wait early
    Given a sleep of L + 1
    When the first timer fires at elapsed L - 0.5
    Then the sleep is still pending and the second timer is 2

  @S-core-30 @PC-042
  Scenario Outline: [LW-11] the rest of a long wait is exact in whole milliseconds
    Then restOfWait(<ms>, <elapsed>) is <result>

    Examples:
      | ms               | elapsed   | result                           |
      | L + 0.5          | 0         | BigInt(L) + 1n                   |
      | L + 1            | L - 0.5   | 2n                               |
      | L + 10           | L + 60000 | -59990n                          |
      | 2 ** 54          | L         | 2n ** 54n - BigInt(L)            |
      | Number.MAX_VALUE | L         | BigInt(Number.MAX_VALUE) - BigInt(L) |

Unit tests are generated from this BDD description.
*/
import { afterEach, describe, expect, it } from '@rstest/core';
import { restOfWait } from '../src/internal/context.ts';
import { TimeoutLimitError } from '../src/named-error.ts';
import { op } from '../src/op.ts';
import type { Result } from '../src/result.ts';
import { run } from '../src/run.ts';
import { timeout } from '../src/timeout.ts';
import type { Op } from '../src/types.ts';
import { abortListenerCount } from './support/listeners.ts';
import { early, untilAborted } from './support/ops.ts';
import { watch } from './support/started.ts';

/** The longest delay one host timer holds. */
const LIMIT = 2_147_483_647;
/** The monotonic reading at the start of every case; not 0, so a reading is never an elapsed time by accident. */
const START = 5_000;
/** Microtask turns that let a settled timer travel through the combinators. */
const TURNS = 50;
/** How late the late timers fire. */
const LATE = 60_000;

interface ArmedTimer {
  readonly delay: number;
  readonly armedAt: number;
  readonly callback: () => void;
  state: 'live' | 'fired' | 'cleared';
}

interface Host {
  readonly timers: readonly ArmedTimer[];
  delays(): readonly number[];
  live(): number;
  /** Fires the newest timer after the reading has advanced by exactly its delay. */
  fireOnTime(): Promise<void>;
  /** Fires the newest timer at `elapsed` ms after the start of the case. */
  fireAt(elapsed: number): Promise<void>;
  restore(): void;
}

/** Lets pending continuations run with microtasks only: the host timers are replaced. */
async function drain(): Promise<void> {
  for (let turn = 0; turn < TURNS; turn += 1) {
    await Promise.resolve();
  }
}

/** Replaces the host timers by a recorder that schedules nothing, and the monotonic reading by one the case sets. */
function controlledHost(): Host {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers: ArmedTimer[] = [];
  let reading = START;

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
    timers,
    delays: () => timers.map((timer) => timer.delay),
    live: () => timers.filter((timer) => timer.state === 'live').length,
    fireOnTime() {
      const timer = newest();
      // A delay that is not above 0 (or NaN) must not move the reading.
      return fire(timer, timer.delay > 0 ? timer.armedAt + timer.delay : timer.armedAt);
    },
    fireAt: (elapsed) => fire(newest(), START + elapsed),
    restore() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
      Reflect.deleteProperty(performance, 'now');
    },
  };
}

let installed: Host | undefined;

function useHost(): Host {
  installed = controlledHost();
  return installed;
}

afterEach(() => {
  installed?.restore();
  installed = undefined;
});

interface Running<A, E> {
  readonly pending: Promise<Result<A, E>>;
  readonly isDone: () => boolean;
}

/** Starts an op on the default clock and returns once its first timer is armed. */
async function started<A, E>(target: Op<A, E>, signal?: AbortSignal): Promise<Running<A, E>> {
  const pending = early(run(target, {}, signal === undefined ? undefined : { signal }));
  const { isDone } = watch(pending);
  await drain();
  return { pending, isDone };
}

function sleeping(ms: number): Op<string> {
  return op('long-wait-sleep')(async (ctx) => {
    await ctx.sleep(ms);
    return 'woke';
  });
}

interface Waiting {
  readonly target: Op<never>;
  /** True once the signal of the op has aborted. */
  isAborted(): boolean;
}

/** An op that waits until its own signal aborts. */
function waitingForAbort(): Waiting {
  let seen: AbortSignal | undefined;
  const target = op('long-wait-abort')<never>((ctx) => {
    seen = ctx.signal;
    return untilAborted(ctx.signal);
  });
  return { target, isAborted: () => seen?.aborted === true };
}

const WOKE = { kind: 'ok', value: 'woke' };

function expectTimeout(result: Result<unknown, unknown>): void {
  expect(result.kind).toBe('failure');
  expect(result.kind === 'failure' ? result.error : undefined).toBeInstanceOf(TimeoutLimitError);
}

describe('core/clock-long-wait', () => {
  it('[LW-01] a wait one millisecond above the limit takes two timers', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT + 1));
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, 1]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
    expect(host.live()).toBe(0);
  });

  it('[LW-02] the parts of a long wait run one after the other', async () => {
    const host = useHost();
    const sleep = await started(sleeping(2 * LIMIT + 5));
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(host.delays()).toEqual([LIMIT, LIMIT]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    expect(host.delays()).toEqual([LIMIT, LIMIT, 5]);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);

    const before = host.timers.length;
    const fraction = await started(sleeping(LIMIT + 0.5));
    await host.fireOnTime();
    expect(host.delays().slice(before)).toEqual([LIMIT, 1]);
    await host.fireOnTime();
    expect(await fraction.pending).toMatchObject(WOKE);
  });

  it('[LW-03] [regression] a wait of exactly the limit takes one timer', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT));
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
    expect(host.timers).toHaveLength(1);
  });

  it.each([0, -5, Number.NaN, 250])(
    '[LW-04] [regression] a wait of %s reaches the host as given',
    async (ms) => {
      const host = useHost();
      const sleep = await started(sleeping(ms));
      expect(host.delays()).toEqual([ms]);
      await host.fireOnTime();
      expect(await sleep.pending).toMatchObject(WOKE);
      expect(host.timers).toHaveLength(1);
    },
  );

  it.each([Number.POSITIVE_INFINITY, Number.MAX_VALUE])(
    '[LW-05] a wait of %s lasts until its signal aborts',
    async (ms) => {
      const host = useHost();
      const controller = new AbortController();
      const sleep = await started(sleeping(ms), controller.signal);
      const listening = abortListenerCount(controller.signal);
      expect(listening).toBeGreaterThan(0);
      for (let part = 1; part <= 3; part += 1) {
        await host.fireOnTime();
        expect(abortListenerCount(controller.signal)).toBe(listening);
      }
      expect(sleep.isDone()).toBe(false);
      expect(host.delays()).toEqual([LIMIT, LIMIT, LIMIT, LIMIT]);
      controller.abort('halt');
      await drain();
      expect(await sleep.pending).toMatchObject({ kind: 'aborted', reason: 'halt' });
      expect(host.timers.at(-1)?.state).toBe('cleared');
      expect(host.live()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    },
  );

  it('[LW-06] an abort during a later part ends the wait', async () => {
    const host = useHost();
    const controller = new AbortController();
    const sleep = await started(sleeping(2 * LIMIT + 5), controller.signal);
    const listening = abortListenerCount(controller.signal);
    expect(listening).toBeGreaterThan(0);
    await host.fireOnTime();
    expect(abortListenerCount(controller.signal)).toBe(listening);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, LIMIT]);
    controller.abort('halt');
    await drain();
    expect(await sleep.pending).toMatchObject({ kind: 'aborted', reason: 'halt' });
    expect(host.timers.at(-1)?.state).toBe('cleared');
    expect(host.timers).toHaveLength(2);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[LW-07] [regression] a long wait on an aborted signal arms no timer', async () => {
    const host = useHost();
    const controller = new AbortController();
    controller.abort('halt');
    const refused = op('long-wait-refused')((ctx) =>
      ctx.sleep(LIMIT + 1, { signal: controller.signal }).then(
        () => 'woke',
        (reason: unknown) => reason,
      ),
    );
    const sleep = await started(refused);
    expect(await sleep.pending).toMatchObject({ kind: 'ok', value: 'halt' });
    expect(host.timers).toHaveLength(0);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[LW-08] a deadline above the limit is not reached by the first timer', async () => {
    const host = useHost();
    const waiting = waitingForAbort();
    const deadline = await started(timeout(waiting.target, LIMIT + 10));
    expect(host.delays()).toEqual([LIMIT]);
    await host.fireOnTime();
    expect(waiting.isAborted()).toBe(false);
    expect(deadline.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, 10]);
    await host.fireOnTime();
    expect(waiting.isAborted()).toBe(true);
    expectTimeout(await deadline.pending);
  });

  it('[LW-09] a late timer ends a wait whose end has passed', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT + 10));
    await host.fireAt(LIMIT + LATE);
    expect(sleep.isDone()).toBe(true);
    expect(await sleep.pending).toMatchObject(WOKE);
    expect(host.delays()).toEqual([LIMIT]);
  });

  it('[LW-09] a late timer orders only what is left', async () => {
    const host = useHost();
    const sleep = await started(sleeping(2 * LIMIT));
    await host.fireAt(LIMIT + 100);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, LIMIT - 100]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
  });

  it('[LW-09] a late timer ends a deadline that has passed', async () => {
    const host = useHost();
    const deadline = await started(timeout(waitingForAbort().target, LIMIT + 10));
    await host.fireAt(LIMIT + LATE);
    expect(deadline.isDone()).toBe(true);
    expectTimeout(await deadline.pending);
    expect(host.delays()).toEqual([LIMIT]);
  });

  it('[LW-10] an early timer does not end the wait early', async () => {
    const host = useHost();
    const sleep = await started(sleeping(LIMIT + 1));
    await host.fireAt(LIMIT - 0.5);
    expect(sleep.isDone()).toBe(false);
    expect(host.delays()).toEqual([LIMIT, 2]);
    await host.fireOnTime();
    expect(await sleep.pending).toMatchObject(WOKE);
  });

  it.each([
    ['L + 0.5', LIMIT + 0.5, 0, BigInt(LIMIT) + 1n],
    ['L + 1', LIMIT + 1, LIMIT - 0.5, 2n],
    ['L + 10', LIMIT + 10, LIMIT + LATE, -59_990n],
    ['2 ** 54', 2 ** 54, LIMIT, 2n ** 54n - BigInt(LIMIT)],
    ['Number.MAX_VALUE', Number.MAX_VALUE, LIMIT, BigInt(Number.MAX_VALUE) - BigInt(LIMIT)],
  ])('[LW-11] the rest of a wait of %s is exact', (_name, ms, elapsed, rest) => {
    expect(restOfWait(ms, elapsed)).toBe(rest);
  });
});
