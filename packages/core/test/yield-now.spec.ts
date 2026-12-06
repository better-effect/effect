import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, rs } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { yieldNow } from '../../kernel/src/yield-now.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { deferred } from '../../kernel/test/support/deferred.ts';
import { expectEqual, typeOnly } from '../../kernel/test/support/expect-type.ts';
import { activeTimeouts, afterTask, nextTask } from '../../kernel/test/support/host-timers.ts';
import { throwNow } from '../../kernel/test/support/ops.ts';
import { observe } from '../../kernel/test/support/probes.ts';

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

const sameDescriptor = (
  left: PropertyDescriptor | undefined,
  right: PropertyDescriptor | undefined,
): boolean =>
  left === undefined || right === undefined
    ? left === right
    : left.value === right.value &&
      left.get === right.get &&
      left.set === right.set &&
      left.writable === right.writable &&
      left.enumerable === right.enumerable &&
      left.configurable === right.configurable;
const ensureRestored = (saved: PropertyDescriptor | undefined): void => {
  if (!sameDescriptor(currentDescriptor(), saved)) {
    throw new Error('the scheduler descriptor was not restored');
  }
};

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
  ensureRestored(processDescriptor);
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
    typeOnly(() => [
      // @ts-expect-error -- yieldNow takes no options
      yieldNow({ signal: abortController().signal }),
    ]);
    expect(yieldNow).toHaveLength(0);
  });

  const hosts: readonly (readonly [string, unknown])[] = [
    ['a host without scheduler', undefined],
    ['a host with a native-like scheduler', { yield: nextTask }],
  ];
  for (const [hostName, hostValue] of hosts) {
    describe(hostName, () => {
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
        ensureRestored(hostDescriptor);
      });

      it('[DL-19] on the fallback path a queued timer runs before the call resumes', async () => {
        removeScheduler();
        const log: string[] = [];
        afterTask(() => {
          log.push('other');
        });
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
        afterTask(() => {
          seenAt = index;
        });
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
        const { pending, timerCalls } = startYieldNow();
        const outcome = observe(pending);
        try {
          await nextTask();
          expect(outcome().state).toBe('pending');
          expect(receivers).toHaveLength(1);
          expect(receivers[0]).toBe(installed);
          expect(timerCalls).toEqual([]);
        } finally {
          held.resolve(undefined);
        }
        await expect(pending).resolves.toBeUndefined();
      });

      const wrongShapes: readonly (readonly [string, unknown])[] = [
        ['{ wait() {} }', { wait() {} }],
        ['{ yield: 1 }', { yield: 1 }],
        ['null', null],
      ];
      for (const [shape, value] of wrongShapes) {
        it(`[DL-19] a scheduler of the wrong shape falls back to the timer: ${shape}`, async () => {
          installScheduler(value);
          const { pending, timerCalls } = startYieldNow();
          await expect(pending).resolves.toBeUndefined();
          expect(timerCalls).toEqual([[expect.any(Function), 0]]);
        });
      }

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

      for (const path of ['fallback', 'platform']) {
        it(`[DL-19] a loop that yields and checks the signal stops on abort: ${path}`, async () => {
          if (path === 'fallback') removeScheduler();
          else installScheduler({ yield: nextTask });
          const controller = abortController();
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
          afterTask(() => {
            controller.abort('halt');
          });
          expect(await pending).toEqual({ kind: 'aborted', reason: 'halt' });
          expect(lastIndex).toBeLessThan(999_999);
        });
      }

      it('[DL-19] an argument signal is ignored', async () => {
        removeScheduler();
        const aborted = abortController();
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
  }
});
