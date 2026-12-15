import { deepStrictEqual } from 'node:assert/strict';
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
  'AIRLOCK_RETRY_BASE AIRLOCK_RETRY_FACTOR AIRLOCK_RETRY_MAX_DELAY AIRLOCK_RETRY_TIMES AbandonedWork DEFAULT_ABANDON_AFTER DEFAULT_ATTEMPT DEFAULT_CLOCK DEFAULT_CONCURRENCY DEFAULT_DETACH_GRACE DEFAULT_EXIT_TIMEOUT DEFAULT_ON_EXIT DEFAULT_RANDOM DEFAULT_RELEASE_DEADLINE_MS DEFAULT_SIGNAL DEFAULT_SIGNALS NamedError TimeoutLimitError airlock airlockSync all allSettled any asResult causeOf err idempotent isTransient map mapError ok op orElse panic provide race recover resource run runMain scope settle settleSync shield tap timeout unreachable unwrap'.split(
    ' ',
  );
const currentDescriptor = (): PropertyDescriptor | undefined =>
  Object.getOwnPropertyDescriptor(globalThis, 'scheduler');
const removeScheduler = (): boolean => Reflect.deleteProperty(globalThis, 'scheduler');
const installScheduler = (value: unknown): object =>
  Object.defineProperty(globalThis, 'scheduler', { value, configurable: true, writable: true });
const restoreDescriptor = (saved: PropertyDescriptor | undefined): unknown =>
  saved === undefined ? removeScheduler() : Object.defineProperty(globalThis, 'scheduler', saved);

const oneZeroDelayTimer = (): readonly unknown[] => [[expect.any(Function), 0]];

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
  deepStrictEqual(currentDescriptor(), processDescriptor);
});

describe('core/yield-now', () => {
  it('[DL-429] the entry exports yieldNow as the same function', async () => {
    const ns: Record<string, unknown> = { ...(await import('../src/index.ts')) };
    expect(ns['yieldNow']).toBe(yieldNow);
    expect(yieldNow).toHaveLength(1);
    expect(Object.keys(ns).toSorted()).toStrictEqual([...NAMES, 'yieldNow'].toSorted());
  });

  it('[DL-429] the type takes optional options with a signal and returns Promise<void>', () => {
    expectEqual<typeof yieldNow, (options?: { readonly signal?: AbortSignal }) => Promise<void>>();
    typeOnly(() => [
      // @ts-expect-error -- the signal must be an AbortSignal
      yieldNow({ signal: 1 }),
    ]);
    expect(yieldNow).toHaveLength(1);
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
        deepStrictEqual(currentDescriptor(), hostDescriptor);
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
        expect(timerCalls).toStrictEqual(oneZeroDelayTimer());
        expect(log).toStrictEqual(['other', 'after']);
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
          async yield(this: unknown): Promise<undefined> {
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
          expect(timerCalls).toStrictEqual([]);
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
          expect(timerCalls).toStrictEqual(oneZeroDelayTimer());
        });
      }

      it('[DL-19] a rejection of the platform yield passes through unchanged', async () => {
        const reason = Symbol('R');
        installScheduler({ yield: async () => Promise.resolve().then(() => throwNow(reason)) });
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
          expect(await pending).toStrictEqual({ kind: 'aborted', reason: 'halt' });
          expect(lastIndex).toBeLessThan(999_999);
        });
      }

      it('[DL-429] an aborted signal rejects with its reason after the yield', async () => {
        const reason = Symbol('halt');
        const aborted = abortController();
        aborted.abort(reason);
        await expect(yieldNow({ signal: aborted.signal })).rejects.toBe(reason);
      });

      it('[DL-429] a signal aborted during the yield rejects with its reason', async () => {
        const reason = Symbol('halt');
        const controller = abortController();
        afterTask(() => {
          controller.abort(reason);
        });
        await expect(yieldNow({ signal: controller.signal })).rejects.toBe(reason);
      });

      it('[DL-429] a signal that is not aborted resolves', async () => {
        await expect(yieldNow({ signal: abortController().signal })).resolves.toBeUndefined();
      });

      it('[DL-429] no options or empty options only yield', async () => {
        await expect(yieldNow()).resolves.toBeUndefined();
        await expect(yieldNow({})).resolves.toBeUndefined();
      });

      it('[DL-429] the signal is read once at the call, so a later change has no effect', async () => {
        const options: { signal?: AbortSignal } = { signal: abortController().signal };
        const pending = yieldNow(options);
        const aborted = abortController();
        aborted.abort('stop');
        options.signal = aborted.signal;
        await expect(pending).resolves.toBeUndefined();
      });

      it('[DL-429] a proxy of the options is asked for the signal one time', async () => {
        const keys: PropertyKey[] = [];
        const options = new Proxy<{ readonly signal?: AbortSignal }>(
          { signal: abortController().signal },
          {
            get(target, key, receiver) {
              keys.push(key);
              const value: unknown = Reflect.get(target, key, receiver);
              return value;
            },
          },
        );
        await expect(yieldNow(options)).resolves.toBeUndefined();
        expect(keys).toStrictEqual(['signal']);
      });

      it('[DL-429] a signal getter that throws rejects before any yield', async () => {
        const reason = Symbol('getter');
        const options = {
          get signal(): AbortSignal {
            return throwNow(reason);
          },
        };
        const spy = rs.spyOn(globalThis, 'setTimeout');
        try {
          await expect(yieldNow(options)).rejects.toBe(reason);
          expect(spy).not.toHaveBeenCalled();
        } finally {
          spy.mockRestore();
        }
      });

      it('[DL-19] the fallback leaves no timer behind', async () => {
        removeScheduler();
        const before = activeTimeouts();
        await yieldNow();
        expect(activeTimeouts()).toBeLessThanOrEqual(before);
      });

      it('[DL-19] the host scheduler is as it was before the suite', () => {
        expect(currentDescriptor()).toStrictEqual(hostSetup);
        expect(currentDescriptor()?.value).toBe(hostValue);
      });
    });
  }
});
