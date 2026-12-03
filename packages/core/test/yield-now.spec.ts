/*
@core @yield-now @DL-19 @DL-66 @DV-07 @CC-19 @PC-011 @PC-034
Feature: core/yield-now
  As an application author
  I want to give the event loop one turn inside a long CPU loop
  So that timers, I/O callbacks and an abort can get through, and nothing yields on its own in my loops

  Governing rules: DL-19 (`yieldNow` is one of the three named mechanisms for CPU-bound work), DL-66 and DL-76 (no automatic yielding), DV-07 (no fiber runtime), BP-08 (a yield is not preemption), QS-18(c) (a loop that yields and checks its signal stops on abort), compat matrix F-16 and G-08 (`scheduler.yield()` is missing on server runtimes and on Safari).
  No ledger rows, so no `@B-` tag. The declaration is `yieldNow(): Promise<void>`: no argument, and it never looks at a signal; the loop calls `signal.throwIfAborted()` itself. It uses the host's `scheduler.yield()` when the host has one (checked at each call) and a `setTimeout(callback, 0)` macrotask otherwise.
  Hosts: every scenario from the third on runs twice, on a host without a global `scheduler` and on a host with a native-like `scheduler` (its `yield` waits for a macrotask). No Background sets `scheduler`: each Given names its own fixture, "the fallback path" (`scheduler` removed) or "the platform path" (`scheduler` installed), so a scenario holds on any host.

  Scenario: the entry exports yieldNow as the same function
    When the module namespace of the entry is read
    Then `yieldNow` is the function of `src/yield-now.ts` with length 0, and the 28 sorted keys are the 27 other runtime names, `isTransient` of #740 among them, plus `yieldNow`

  Scenario: the type is a function of no arguments returning Promise<void>
    When the declared type is checked at compile time
    Then `typeof yieldNow` is exactly `() => Promise<void>`, and `yieldNow({ signal })` is a compile error

  Scenario: on the fallback path a queued timer runs before the call resumes
    Given the fallback path and a callback queued with `setTimeout(callback, 0)`
    When `await yieldNow()` resumes
    Then the callback has already run, and the synchronous part of the call started exactly one timer, with delay 0

  Scenario: a CPU loop that awaits yieldNow lets a queued timer run before it ends
    Given the fallback path and a callback queued before a loop that awaits `yieldNow()` every 10000 of 100000 iterations
    Then the callback runs at an iteration below 100000

  Scenario: on the platform path the platform yield is used and awaited
    Given the platform path with a `yield` that returns a promise the test holds
    When `yieldNow()` is called and a full macrotask passes
    Then `yield` was called once on the installed scheduler, the synchronous part of the call started no timer, and the call has neither resolved nor rejected
    And after the held promise is resolved, the call resolves to `undefined`

  Scenario Outline: a scheduler of the wrong shape falls back to the timer
    Given the platform path with the scheduler value <shape>
    Then `await yieldNow()` does not throw, its synchronous part starts exactly one timer with delay 0, and it resolves to `undefined`
    Examples: `{ wait() {} }` (as on Workers), `{ yield: 1 }` and `null`

  Scenario: a rejection of the platform yield passes through unchanged
    Given the platform path with a `yield` that returns a promise rejected with a unique value R
    Then `yieldNow()` returns a promise without throwing, and it rejects with R itself

  Scenario: a synchronous throw of the platform yield becomes a rejection
    Given the platform path with a `yield` that throws a unique value R
    Then `yieldNow()` returns a promise without throwing, and it rejects with R itself

  Scenario Outline: a loop that yields and checks the signal stops on abort
    Given the <path> path and an op that, every 1000 of 1000000 iterations, awaits `yieldNow()` and then calls `signal.throwIfAborted()`
    And a caller that aborts with reason `halt` from a timer queued right after `run` starts
    Then `run` settles with `{ kind: 'aborted', reason: 'halt' }`, and the loop stopped before its last iteration
    Examples: `fallback` (`scheduler` removed) and `platform` (`yield` resolves from a timer)

  Scenario: an argument signal is ignored
    Given the fallback path and an already aborted signal passed to `yieldNow` through a cast
    Then `await yieldNow({ signal })` resolves to `undefined`: it reads no argument and checks no signal

  Scenario: the fallback leaves no timer behind
    Given the fallback path and the count of active `Timeout` resources
    Then after `await yieldNow()` there are no more active `Timeout` resources than before

  Scenario: the host scheduler is as it was before the suite
    When the last case of a host block runs, after cases that removed or replaced `scheduler`
    Then the own property descriptor of `scheduler` is the host's: absent without one, the same object with one
Unit tests are generated from this BDD description.
*/
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { yieldNow } from '../src/yield-now.ts';
import { deferred } from './support/deferred.ts';
import { expectEqual, typeOnly } from './support/expect-type.ts';
import { throwNow } from './support/ops.ts';

const NAMES =
  'DEFAULT_RELEASE_DEADLINE_MS NamedError TimeoutLimitError airlock all allSettled any asResult err idempotent isTransient map mapError ok op orElse provide race recover resource run settle shield tap timeout unreachable unwrap'.split(
    ' ',
  );
const currentDescriptor = (): PropertyDescriptor | undefined =>
  Object.getOwnPropertyDescriptor(globalThis, 'scheduler');
const removeScheduler = (): boolean => Reflect.deleteProperty(globalThis, 'scheduler');
const installScheduler = (value: unknown): object =>
  Object.defineProperty(globalThis, 'scheduler', { value, configurable: true, writable: true });
const restoreDescriptor = (saved: PropertyDescriptor | undefined): unknown =>
  saved === undefined ? removeScheduler() : Object.defineProperty(globalThis, 'scheduler', saved);
const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const activeTimeouts = (): number =>
  process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;

/** Calls yieldNow with `setTimeout` spied on for that synchronous call only. */
function startYieldNow(): { pending: Promise<void>; timerCalls: unknown[] } {
  const spy = rs.spyOn(globalThis, 'setTimeout');
  try {
    return { pending: yieldNow(), timerCalls: [...spy.mock.calls] };
  } finally {
    spy.mockRestore();
  }
}

let processDescriptor: PropertyDescriptor | undefined;
beforeAll(() => {
  processDescriptor = currentDescriptor();
});
afterAll(() => {
  restoreDescriptor(processDescriptor);
  expect(currentDescriptor()).toEqual(processDescriptor);
});

describe('core/yield-now', () => {
  it('[DL-19] the entry exports yieldNow as the same function', async () => {
    const ns: Record<string, unknown> = { ...(await import('../src/index.ts')) };
    expect(ns['yieldNow']).toBe(yieldNow);
    expect(yieldNow).toHaveLength(0);
    expect(Object.keys(ns).sort()).toEqual([...NAMES, 'yieldNow'].sort());
  });

  it('[DL-19] the type is a function of no arguments returning Promise<void>', () => {
    expectEqual<typeof yieldNow, () => Promise<void>>();
    typeOnly(() => {
      // @ts-expect-error yieldNow takes no options
      void yieldNow({ signal: new AbortController().signal });
    });
    expect(yieldNow).toHaveLength(0);
  });

  describe.each([
    ['a host without scheduler', undefined],
    ['a host with a native-like scheduler', { yield: nextTask }],
  ])('%s', (_name, hostValue) => {
    let hostSetup: PropertyDescriptor | undefined;
    let hostDescriptor: PropertyDescriptor | undefined;
    beforeAll(() => {
      if (hostValue === undefined) removeScheduler();
      else installScheduler(hostValue);
      hostSetup = currentDescriptor();
    });
    beforeEach(() => {
      hostDescriptor = currentDescriptor();
    });
    afterEach(() => {
      rs.restoreAllMocks();
      restoreDescriptor(hostDescriptor);
      expect(currentDescriptor()).toEqual(hostDescriptor);
    });

    it('[DL-19] on the fallback path a queued timer runs before the call resumes', async () => {
      removeScheduler();
      const log: string[] = [];
      setTimeout(() => log.push('other'), 0);
      const { pending, timerCalls } = startYieldNow();
      await pending;
      log.push('after');
      expect(timerCalls).toEqual([[expect.any(Function), 0]]);
      expect(log).toEqual(['other', 'after']);
    });

    it('[DL-19] a CPU loop that awaits yieldNow lets a queued timer run before it ends', async () => {
      removeScheduler();
      let index = 0;
      let seenAt = Number.POSITIVE_INFINITY;
      setTimeout(() => {
        seenAt = index;
      }, 0);
      for (; index < 100_000; index += 1) {
        if (index % 10_000 === 9_999) await yieldNow();
      }
      expect(seenAt).toBeLessThan(100_000);
    });

    it('[DL-19] on the platform path the platform yield is used and awaited', async () => {
      const held = deferred<undefined>();
      const receivers: unknown[] = [];
      const installed = {
        yield(this: unknown): Promise<undefined> {
          receivers.push(this);
          return held.promise;
        },
      };
      installScheduler(installed);
      let outcome = 'pending';
      const { pending, timerCalls } = startYieldNow();
      pending.then(
        () => {
          outcome = 'fulfilled';
        },
        () => {
          outcome = 'rejected';
        },
      );
      try {
        await nextTask();
        expect(outcome).toBe('pending');
        expect(receivers).toHaveLength(1);
        expect(receivers[0]).toBe(installed);
        expect(timerCalls).toEqual([]);
      } finally {
        held.resolve(undefined);
      }
      await expect(pending).resolves.toBeUndefined();
    });

    it.each([
      ['{ wait() {} }', { wait() {} }],
      ['{ yield: 1 }', { yield: 1 }],
      ['null', null],
    ])(
      '[DL-19] a scheduler of the wrong shape falls back to the timer: %s',
      async (_shape, value) => {
        installScheduler(value);
        const { pending, timerCalls } = startYieldNow();
        await expect(pending).resolves.toBeUndefined();
        expect(timerCalls).toEqual([[expect.any(Function), 0]]);
      },
    );

    it('[DL-19] a rejection of the platform yield passes through unchanged', async () => {
      const reason = Symbol('R');
      installScheduler({ yield: () => Promise.resolve().then(() => throwNow(reason)) });
      await expect(yieldNow()).rejects.toBe(reason);
    });

    it('[DL-19] a synchronous throw of the platform yield becomes a rejection', async () => {
      const reason = Symbol('R');
      installScheduler({ yield: () => throwNow(reason) });
      await expect(yieldNow()).rejects.toBe(reason);
    });

    it.each(['fallback', 'platform'])(
      '[DL-19] a loop that yields and checks the signal stops on abort: %s',
      async (path) => {
        if (path === 'fallback') removeScheduler();
        else installScheduler({ yield: nextTask });
        const controller = new AbortController();
        let lastIndex = -1;
        const cpuLoop = op('cpuLoop')(async ({ signal }) => {
          for (let index = 0; index < 1_000_000; index += 1) {
            lastIndex = index;
            if (index % 1_000 === 999) {
              await yieldNow();
              signal.throwIfAborted();
            }
          }
          return 'done';
        });
        const pending = run(cpuLoop, {}, { signal: controller.signal });
        setTimeout(() => {
          controller.abort('halt');
        }, 0);
        expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
        expect(lastIndex).toBeLessThan(999_999);
      },
    );

    it('[DL-19] an argument signal is ignored', async () => {
      removeScheduler();
      const aborted = new AbortController();
      aborted.abort('stop');
      const withOptions = yieldNow as (options: unknown) => Promise<void>;
      await expect(withOptions({ signal: aborted.signal })).resolves.toBeUndefined();
    });

    it('[DL-19] the fallback leaves no timer behind', async () => {
      removeScheduler();
      const before = activeTimeouts();
      await yieldNow();
      expect(activeTimeouts()).toBeLessThanOrEqual(before);
    });

    it('[DL-19] the host scheduler is as it was before the suite', () => {
      expect(currentDescriptor()).toEqual(hostSetup);
      expect(currentDescriptor()?.value).toBe(hostValue);
    });
  });
});
