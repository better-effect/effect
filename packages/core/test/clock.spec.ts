/*
@core @clock
Feature: core/clock
  As an author of ops and of fake clocks
  I want one `Clock` contract where the signal of a sleep travels inside an options object
  so that every call follows the options-last rule and a clock implementation never has to guess a positional argument.

  # ------------------------------------------------------------ the call shape handed to a clock

  @B-Clock-coreconc01-01 @DL-25 @V-01 @CF-07 @phase3
  Scenario: a custom clock receives sleep(ms, { signal }) with the run's own signal
    Given a recording clock and a controller whose signal is passed to the run
    And a body that awaits sleep(250)
    When the op runs with { clock, signal }
    Then the clock recorded exactly one sleep call
    And its first argument is 250
    And its second argument is an object whose signal is the run's signal (Object.is)
    And the call had exactly two arguments

  @B-Clock-coreconc01-01 @DL-25 @phase3
  Scenario: a run without a signal still hands the clock an options object with a never-aborting signal
    Given a recording clock and a body that awaits sleep(10)
    When the op runs with { clock } and no signal
    Then the clock recorded one call with first argument 10
    And its options object holds a signal whose aborted flag is false
    And that signal is the same object the body sees as its own signal

  @B-TestClock-coreconc05-06 @DL-25 @phase3
  Scenario: sleep(ms, { signal: null }) reaches the clock as "no signal"
    Given a recording clock and a body that awaits sleep(40, { signal: null })
    When the op runs with { clock } and an aborted-later controller's signal
    Then the clock recorded one call with first argument 40
    And the options object it received carries signal undefined (not null, not the run's signal)

  @B-Clock-coreconc01-01 @DL-25 @phase3
  Scenario: an explicit signal in the options replaces the run's signal for that one sleep
    Given a recording clock, the run's signal R and another controller's signal S
    And a body that awaits sleep(5, { signal: S })
    When the op runs with { clock, signal: R }
    Then the clock received the options object whose signal is S (Object.is), not R

  @B-Clock-coreconc01-01 @DL-25 @phase3
  Scenario: now and random do not take part in the options change
    Given a recording clock whose now() returns 1234 and a body returning [now(), random()] with random fixed at 0.5
    When the op runs with { clock, random }
    Then the value is [1234, 0.5]
    And the clock recorded no sleep call

  # ------------------------------------------------------------ cleanup after an abort stays on the clock

  @B-TestClock-coreconc05-06 @DL-25 @upstream:TestClock.test.ts:150 @phase3
  Scenario: cleanup can still wait on the clock after the abort with sleep(ms, { signal: null })
    Given a manual clock and a controller on the run
    And a body that waits on its signal, with "finally { log.push('cleanup started'); await sleep(1000, { signal: null }); log.push('cleanup finished') }"
    When the run has started and the controller aborts with "halt"
    Then the log is ["cleanup started"] and the run has not settled
    And the manual clock has exactly one pending timer of 1000 ms
    When the clock advances by 1000
    Then the log is ["cleanup started", "cleanup finished"]
    And the run settles `{ kind: 'aborted', reason: "halt" }`
    # ledger pre-propagation: the statement says "after advance(1000)", unchanged; only the call shape is new

  @B-TestClock-coreconc05-06 @DL-25 @phase3
  Scenario: a plain sleep(ms) in cleanup rejects at once with the abort reason and registers no timer
    Given the same manual clock, controller and body, but the cleanup calls sleep(1000) without options
    When the controller aborts with "halt"
    Then the cleanup's sleep rejects with "halt" before any clock advance
    And "cleanup finished" is never logged
    And the manual clock has no pending timers

  # ------------------------------------------------------------ the default clock

  @B-Clock-coreconc01-01 @upstream:Clock.test.ts:5
  Scenario: the default clock's now() follows wall time
    Given a body returning now()
    When the op runs with no context between two reads of Date.now()
    Then the value lies between the two reads, inclusive

  @B-Clock-coreconc01-01 @upstream:Clock.test.ts:5
  Scenario: a clock whose wall time jumps forwards and backwards is followed exactly
    Given a manual clock whose wall time is set to 5000, then to 9000, then back to 1000, with a body that reads now() after each change
    Then the readings are 5000, 9000 and 1000
    And BigInt(now()) * 1_000_000n is 1_000_000_000n for the last reading (nanoseconds are derived, there is no second reading)

  @B-Clock-coreconc01-02 @Q-C08-05 @upstream:Clock.test.ts:5
  Scenario: the default monotonic reading never decreases
    Given the default clock object reachable from a run's context
    When monotonic() is read 1000 times in a row
    Then each reading is greater than or equal to the previous one

  @B-Clock-coreconc01-02 @Q-C08-05
  Scenario: the manual clock moves wall time and monotonic time apart
    Given a manual clock with monotonic reading 0 and wall time 1000
    When wall time is set back to 0 without advancing the clock
    Then monotonic() still reads 0
    When the clock advances by 100 ms
    Then monotonic() reads 100 and now() reads 100

  @new @DL-25 @phase3
  Scenario: the default clock's sleep(ms, { signal }) resolves after the delay
    Given the default clock and fake timers (or a real 20 ms delay)
    When sleep(20, { signal }) is called with a live signal and 20 ms pass
    Then the returned promise resolves with undefined
    And the signal has no abort listener left (counter 0)

  @new @DL-25 @phase3
  Scenario: the default clock's sleep rejects with signal.reason on abort and clears its timer
    Given the default clock and a live signal
    When sleep(60_000, { signal }) is pending and the controller aborts with reason R
    Then the promise rejects with R (Object.is) without any time passing
    And no timer of the sleep is left pending
    And the signal has no abort listener left (counter 0)

  @new @DL-25 @phase3
  Scenario: an already aborted signal rejects at once and creates neither timer nor listener
    Given a signal aborted with reason R before the call
    When the default clock's sleep(1000, { signal }) is called
    Then it rejects with R (Object.is)
    And no timer was created and the listener counter was never above 0

  @new @DL-25 @phase3
  Scenario: sleep(ms) with no options or with { signal: undefined } is not abortable
    Given the default clock and fake timers
    When sleep(30) and sleep(30, {}) and sleep(30, { signal: undefined }) are called and 30 ms pass
    Then all three resolve with undefined

  @new @DL-25 @phase3
  Scenario: sleep(0) resolves on the next timer turn and not synchronously
    Given the default clock
    When sleep(0, { signal }) is called with a live signal
    Then the promise is still pending in the same synchronous turn
    And it resolves once the timer turn has run

  # ------------------------------------------------------------ invalid and exceptional

  @new @DL-25 @CF-07 @phase3
  Scenario: a clock whose sleep still takes a positional signal is a type error
    Given an object { now: () => 0, sleep: (ms: number, signal?: AbortSignal) => Promise.resolve() }
    When it is assigned to the type Clock (checked with expect-type)
    Then the assignment is a compile error, because an options object is not an AbortSignal
    And { now: () => 0, sleep: (ms: number, options?: SleepOptions) => Promise.resolve() } is assignable to Clock

  @new @DL-25 @phase3
  Scenario: calling a clock's sleep with a bare AbortSignal as the second argument is a type error
    Given a value clock of type Clock and a signal S
    Then clock.sleep(10, S) is a compile error
    And clock.sleep(10, { signal: S }) and clock.sleep(10, { signal: null }) and clock.sleep(10) compile

  @new @DL-25 @phase3
  Scenario: a clock whose sleep rejects is a defect of the op unless the rejection is the abort reason
    Given a clock whose sleep(ms, options) rejects with the object X = { code: "tick-broke" } while the run is not aborted
    And a body that awaits sleep(5)
    When the op is settled
    Then the outcome is `{ kind: 'defect', defect: X }` with the identical object
    # a clock failure is never a typed failure; Clock has no error channel

  @new @DL-25 @phase3
  Scenario: a throwing clock sleep (synchronous throw) is a defect with the thrown value
    Given a clock whose sleep throws the Error "no timers" synchronously
    When settle(sleeping op) runs with { clock }
    Then the outcome is `{ kind: 'defect', defect: that Error }`
Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/prefer-promise-reject-errors -- abort reasons and defects are arbitrary values by design */
/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
/* eslint-disable @typescript-eslint/no-unused-vars, @typescript-eslint/require-await -- clock stubs ignore their arguments; async bodies model ops without awaits */
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { REAL_CLOCK } from '../src/internal/context.ts';
import type { Clock, SleepOptions } from '../src/types.ts';
import { expectAssignable, expectNotAssignable, typeOnly } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { manualClock } from './support/manual-clock.ts';
import { flush, settledPlain } from './support/ops.ts';

interface RecordedSleep {
  readonly args: readonly unknown[];
}

interface RecordingClock extends Clock {
  readonly calls: RecordedSleep[];
}

/** A clock whose sleep records its raw arguments and resolves at once. */
function recordingClock(wall = 0): RecordingClock {
  const calls: RecordedSleep[] = [];
  return {
    calls,
    now: () => wall,
    sleep(...args: [number, SleepOptions?]) {
      calls.push({ args });
      return Promise.resolve();
    },
  };
}

function optionsOf(call: RecordedSleep | undefined): SleepOptions | undefined {
  const second = call?.args[1];
  return typeof second === 'object' && second !== null ? second : undefined;
}

/** Watches setTimeout and clearTimeout so a test can say which timers are still pending. */
function trackTimers(): {
  readonly created: () => number;
  readonly live: () => number;
  readonly restore: () => void;
} {
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const handles = new Set<unknown>();
  let created = 0;
  globalThis.setTimeout = ((handler: () => void, ms?: number) => {
    created += 1;
    const handle = realSet(() => {
      handles.delete(handle);
      handler();
    }, ms);
    handles.add(handle);
    return handle;
  }) as typeof setTimeout;
  globalThis.clearTimeout = (handle: NodeJS.Timeout | string | number | undefined) => {
    handles.delete(handle);
    realClear(handle);
  };
  return {
    created: () => created,
    live: () => handles.size,
    restore() {
      globalThis.setTimeout = realSet;
      globalThis.clearTimeout = realClear;
    },
  };
}

/** Counts how many times an abort listener was added to a signal, ever. */
function countAdds(signal: AbortSignal): () => number {
  let adds = 0;
  const original = signal.addEventListener.bind(signal);
  signal.addEventListener = ((...args: Parameters<AbortSignal['addEventListener']>) => {
    if (args[0] === 'abort') adds += 1;
    original(...args);
  }) as AbortSignal['addEventListener'];
  return () => adds;
}

function untilAbort(signal: AbortSignal): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    signal.addEventListener(
      'abort',
      () => {
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

type Settled<T> =
  | { readonly state: 'pending' }
  | { readonly state: 'resolved'; readonly value: T }
  | { readonly state: 'rejected'; readonly reason: unknown };

function observe<T>(pending: Promise<T>): () => Settled<T> {
  let seen: Settled<T> = { state: 'pending' };
  pending.then(
    (value) => {
      seen = { state: 'resolved', value };
    },
    (reason: unknown) => {
      seen = { state: 'rejected', reason };
    },
  );
  return () => seen;
}

describe('core/clock', () => {
  // ------------------------------------------------------------ the call shape handed to a clock

  it("[B-Clock-coreconc01-01] a custom clock receives sleep(ms, { signal }) with the run's own signal", async () => {
    const clock = recordingClock();
    const controller = new AbortController();
    const target = op('target')(async ({ sleep }) => {
      await sleep(250);
    });
    const outcome = await settledPlain(target, { clock, signal: controller.signal });
    expect(outcome).toEqual({ kind: 'ok', value: undefined });
    expect(clock.calls.length).toBe(1);
    const call = clock.calls[0];
    expect(call?.args.length).toBe(2);
    expect(call?.args[0]).toBe(250);
    const options = optionsOf(call);
    expect(options).toBeDefined();
    expect(Object.is(options?.signal, controller.signal)).toBe(true);
  });

  it('[B-Clock-coreconc01-01] a run without a signal still hands the clock an options object', async () => {
    const clock = recordingClock();
    let bodySignal: AbortSignal | undefined;
    const target = op('target')(async ({ sleep, signal }) => {
      bodySignal = signal;
      await sleep(10);
    });
    const outcome = await settledPlain(target, { clock });
    expect(outcome).toEqual({ kind: 'ok', value: undefined });
    expect(clock.calls.length).toBe(1);
    expect(clock.calls[0]?.args[0]).toBe(10);
    expect(bodySignal?.aborted).toBe(false);
  });

  it('[B-TestClock-coreconc05-06] sleep(ms, { signal: null }) reaches the clock as "no signal"', async () => {
    const clock = recordingClock();
    const controller = new AbortController();
    const target = op('target')(async ({ sleep }) => {
      await sleep(40, { signal: null });
    });
    const outcome = await settledPlain(target, { clock, signal: controller.signal });
    expect(outcome).toEqual({ kind: 'ok', value: undefined });
    expect(clock.calls.length).toBe(1);
    const call = clock.calls[0];
    expect(call?.args[0]).toBe(40);
    const options = optionsOf(call);
    expect(options).toBeDefined();
    expect(options !== undefined && 'signal' in options).toBe(true);
    expect(options?.signal).toBeUndefined();
  });

  it("[B-Clock-coreconc01-01] an explicit signal in the options replaces the run's signal for that one sleep", async () => {
    const clock = recordingClock();
    const run = new AbortController();
    const other = new AbortController();
    const target = op('target')(async ({ sleep }) => {
      await sleep(5, { signal: other.signal });
    });
    const outcome = await settledPlain(target, { clock, signal: run.signal });
    expect(outcome).toEqual({ kind: 'ok', value: undefined });
    expect(clock.calls.length).toBe(1);
    const options = optionsOf(clock.calls[0]);
    expect(Object.is(options?.signal, other.signal)).toBe(true);
    expect(Object.is(options?.signal, run.signal)).toBe(false);
  });

  it('[B-Clock-coreconc01-01] now and random do not take part in the options change', async () => {
    const clock = recordingClock(1234);
    const target = op('target')(async ({ now, random }) => [now(), random()]);
    const outcome = await settledPlain(target, { clock, random: () => 0.5 });
    expect(outcome).toEqual({ kind: 'ok', value: [1234, 0.5] });
    expect(clock.calls.length).toBe(0);
  });

  // ------------------------------------------------------------ cleanup after an abort stays on the clock

  it('[B-TestClock-coreconc05-06] cleanup can still wait on the clock after the abort with sleep(ms, { signal: null })', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const log: string[] = [];
    const target = op('target')(async ({ signal, sleep }) => {
      try {
        await untilAbort(signal);
      } finally {
        log.push('cleanup started');
        await sleep(1000, { signal: null });
        log.push('cleanup finished');
      }
    });
    const pending = settledPlain(target, { clock, signal: controller.signal });
    const state = observe(pending);
    await flush();
    controller.abort('halt');
    await flush();
    expect(log).toEqual(['cleanup started']);
    expect(state().state).toBe('pending');
    expect(clock.pending()).toBe(1);
    await clock.advance(1000);
    expect(log).toEqual(['cleanup started', 'cleanup finished']);
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  it('[B-TestClock-coreconc05-06] a plain sleep(ms) in cleanup rejects at once with the abort reason and registers no timer', async () => {
    const clock = manualClock();
    const controller = new AbortController();
    const log: string[] = [];
    let cleanupRejection: unknown;
    const target = op('target')(async ({ signal, sleep }) => {
      try {
        await untilAbort(signal);
      } finally {
        log.push('cleanup started');
        try {
          await sleep(1000);
          log.push('cleanup finished');
        } catch (thrown) {
          cleanupRejection = thrown;
        }
      }
    });
    const pending = settledPlain(target, { clock, signal: controller.signal });
    await flush();
    controller.abort('halt');
    await flush();
    expect(cleanupRejection).toBe('halt');
    expect(log).toEqual(['cleanup started']);
    expect(clock.pending()).toBe(0);
    expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
  });

  // ------------------------------------------------------------ the default clock

  it("[B-Clock-coreconc01-01] the default clock's now() follows wall time", async () => {
    const target = op('target')(async ({ now }) => now());
    const before = Date.now();
    const outcome = await settledPlain(target);
    const after = Date.now();
    expect(outcome.kind).toBe('ok');
    const value = outcome.kind === 'ok' ? outcome.value : Number.NaN;
    expect(value).toBeGreaterThanOrEqual(before);
    expect(value).toBeLessThanOrEqual(after);
  });

  it('[B-Clock-coreconc01-01] a clock whose wall time jumps forwards and backwards is followed exactly', async () => {
    const clock = manualClock();
    const readings: number[] = [];
    clock.setWall(5000);
    readings.push(clock.now());
    clock.setWall(9000);
    readings.push(clock.now());
    clock.setWall(1000);
    readings.push(clock.now());
    expect(readings).toEqual([5000, 9000, 1000]);
    expect(BigInt(readings[2] ?? 0) * 1_000_000n).toBe(1_000_000_000n);
    const target = op('target')(async ({ now }) => now());
    expect(await settledPlain(target, { clock })).toEqual({ kind: 'ok', value: 1000 });
  });

  it('[B-Clock-coreconc01-02] the default monotonic reading never decreases', () => {
    const monotonic = REAL_CLOCK.monotonic;
    expect(typeof monotonic).toBe('function');
    let previous = monotonic?.() ?? Number.NaN;
    expect(Number.isFinite(previous)).toBe(true);
    for (let i = 0; i < 1000; i += 1) {
      const next = monotonic?.() ?? Number.NaN;
      expect(next >= previous).toBe(true);
      previous = next;
    }
  });

  it('[B-Clock-coreconc01-02] the manual clock moves wall time and monotonic time apart', async () => {
    const clock = manualClock(1000);
    expect(clock.monotonic()).toBe(0);
    expect(clock.now()).toBe(1000);
    clock.setWall(0);
    expect(clock.monotonic()).toBe(0);
    await clock.advance(100);
    expect(clock.monotonic()).toBe(100);
    expect(clock.now()).toBe(100);
  });

  it("[new] the default clock's sleep(ms, { signal }) resolves after the delay", async () => {
    const controller = new AbortController();
    const timers = trackTimers();
    try {
      const pending = REAL_CLOCK.sleep(20, { signal: controller.signal });
      const state = observe(pending);
      expect(abortListenerCount(controller.signal)).toBe(1);
      expect(state().state).toBe('pending');
      await expect(pending).resolves.toBeUndefined();
      expect(state()).toEqual({ state: 'resolved', value: undefined });
      expect(timers.created()).toBe(1);
      expect(timers.live()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      timers.restore();
    }
  });

  it("[new] the default clock's sleep rejects with signal.reason on abort and clears its timer", async () => {
    const controller = new AbortController();
    const reason = { code: 'stop-now' };
    const timers = trackTimers();
    try {
      const pending = REAL_CLOCK.sleep(60_000, { signal: controller.signal });
      const caught = pending.then(
        () => ({ settled: 'resolved' as const, reason: undefined }),
        (thrown: unknown) => ({ settled: 'rejected' as const, reason: thrown }),
      );
      expect(timers.live()).toBe(1);
      expect(abortListenerCount(controller.signal)).toBe(1);
      controller.abort(reason);
      const result = await caught;
      expect(result.settled).toBe('rejected');
      expect(Object.is(result.reason, reason)).toBe(true);
      expect(timers.live()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      timers.restore();
    }
  });

  it('[new] an already aborted signal rejects at once and creates neither timer nor listener', async () => {
    const controller = new AbortController();
    const reason = { code: 'already' };
    controller.abort(reason);
    const adds = countAdds(controller.signal);
    const timers = trackTimers();
    try {
      const pending = REAL_CLOCK.sleep(1000, { signal: controller.signal });
      const caught = await pending.then(
        () => ({ settled: 'resolved' as const, reason: undefined }),
        (thrown: unknown) => ({ settled: 'rejected' as const, reason: thrown }),
      );
      expect(caught.settled).toBe('rejected');
      expect(Object.is(caught.reason, reason)).toBe(true);
      expect(timers.created()).toBe(0);
      expect(adds()).toBe(0);
      expect(abortListenerCount(controller.signal)).toBe(0);
    } finally {
      timers.restore();
    }
  });

  it('[new] sleep(ms) with no options or with { signal: undefined } is not abortable', async () => {
    const results = await Promise.all([
      REAL_CLOCK.sleep(30),
      REAL_CLOCK.sleep(30, {}),
      REAL_CLOCK.sleep(30, { signal: undefined }),
    ]);
    expect(results).toEqual([undefined, undefined, undefined]);
  });

  it('[new] sleep(0) resolves on the next timer turn and not synchronously', async () => {
    const controller = new AbortController();
    const pending = REAL_CLOCK.sleep(0, { signal: controller.signal });
    const state = observe(pending);
    expect(state().state).toBe('pending');
    await Promise.resolve();
    expect(state().state).toBe('pending');
    await pending;
    expect(state()).toEqual({ state: 'resolved', value: undefined });
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  // ------------------------------------------------------------ invalid and exceptional

  it('[new] a clock whose sleep still takes a positional signal is a type error', async () => {
    const legacy = {
      now: () => 0,
      sleep: (_ms: number, _signal?: AbortSignal) => Promise.resolve(),
    };
    const current = {
      now: () => 0,
      sleep: (_ms: number, _options?: SleepOptions) => Promise.resolve(),
    };
    expectNotAssignable<Clock, typeof legacy>();
    expectAssignable<Clock, typeof current>();
    const clock: Clock = current;
    await expect(clock.sleep(1, { signal: null })).resolves.toBeUndefined();
  });

  it("[new] calling a clock's sleep with a bare AbortSignal as the second argument is a type error", async () => {
    const clock = recordingClock();
    const signal = new AbortController().signal;
    typeOnly(() => {
      // @ts-expect-error a bare signal is not an options object
      void clock.sleep(10, signal);
    });
    await clock.sleep(10, { signal });
    await clock.sleep(10, { signal: null });
    await clock.sleep(10);
    expect(clock.calls.length).toBe(3);
    expect(Object.is(optionsOf(clock.calls[0])?.signal, signal)).toBe(true);
    expect(optionsOf(clock.calls[1])?.signal).toBeNull();
    expect(clock.calls[2]?.args.length).toBe(1);
  });

  it('[new] a clock whose sleep rejects is a defect of the op unless the rejection is the abort reason', async () => {
    const broken = { code: 'tick-broke' };
    const clock: Clock = {
      now: () => 0,
      sleep: (_ms, _options) => Promise.reject(broken),
    };
    const target = op('target')(async ({ sleep }) => {
      await sleep(5);
    });
    const outcome = await settledPlain(target, { clock });
    expect(outcome.kind).toBe('defect');
    expect(outcome).toEqual({ kind: 'defect', defect: broken });
    expect(outcome.kind === 'defect' ? outcome.defect : undefined).toBe(broken);
  });

  it('[new] a throwing clock sleep (synchronous throw) is a defect with the thrown value', async () => {
    const thrown = new Error('no timers');
    const clock: Clock = {
      now: () => 0,
      sleep: (_ms, _options) => {
        throw thrown;
      },
    };
    const target = op('target')(async ({ sleep }) => {
      await sleep(5);
    });
    const outcome = await settledPlain(target, { clock });
    expect(outcome).toEqual({ kind: 'defect', defect: thrown });
    expect(outcome.kind === 'defect' ? outcome.defect : undefined).toBe(thrown);
  });
});
