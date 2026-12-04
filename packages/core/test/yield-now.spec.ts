import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { yieldNow } from '../../kernel/src/yield-now.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectEqual, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';

const NAMES =
  'AIRLOCK_RETRY_BASE AIRLOCK_RETRY_FACTOR AIRLOCK_RETRY_MAX_DELAY AIRLOCK_RETRY_TIMES AbandonedWork DEFAULT_ABANDON_AFTER DEFAULT_ON_EXIT DEFAULT_RELEASE_DEADLINE_MS NamedError TimeoutLimitError airlock all allSettled any asResult err idempotent isTransient map mapError ok op orElse provide race recover resource run scope settle shield tap timeout unreachable unwrap'.split(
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
