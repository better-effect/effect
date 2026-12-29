import { getEventListeners } from 'node:events';
import { promiseHooks } from 'node:v8';
import { panic } from '@better-effect/kernel';
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../../kernel/src/airlock.ts';
import { run } from '../../kernel/src/run.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { flush, onAbort } from '../../kernel/test/support/ops.ts';
import { countAbortAdds } from '../../kernel/test/support/probes.ts';
import { thrownBy } from '../../kernel/test/support/thrown-by.ts';
import { collectUnhandled, settledProbe } from '../../kernel/test/support/unhandled.ts';
import type { Gate, GateWaitOptions } from '../src/index.ts';
import { gate } from '../src/index.ts';

async function note(order: number[], label: number, pending: Promise<void>): Promise<void> {
  await pending;
  order.push(label);
}

interface Registering {
  readonly pending: Promise<void>;
  readonly isDone: () => boolean;
}

function dispatchAborts(signal: AbortSignal, times: number): void {
  for (let i = 0; i < times; i += 1) signal.dispatchEvent(new Event('abort'));
}

function waitDuring(latch: Gate, action: () => void, options?: GateWaitOptions): Registering {
  let made = 0;
  const stop = promiseHooks.onInit(() => {
    made += 1;
    if (made === 2) action();
  });
  const pending = latch.wait(options);
  Reflect.apply(stop, undefined, []);
  const { isDone } = settledProbe(pending);
  return { pending, isDone };
}

describe('sync/gate', () => {
  it('[B-Latch-coreconc02-02] [regression] a new gate is closed and open works at once', () => {
    const latch = gate();
    expect(latch.closed).toBe(true);
    latch.open();
    expect(latch.closed).toBe(false);
  });

  it('[gate:2] startOpen is read once at the call', async () => {
    let reads = 0;
    const options = {
      get startOpen(): boolean {
        reads += 1;
        return true;
      },
    };
    const latch = gate(options);
    expect(latch.closed).toBe(false);
    await expect(latch.wait()).resolves.toBeUndefined();
    latch.close();
    latch.open();
    expect(reads).toBe(1);
  });

  it('[gate:3] the entry exports gate and its frozen default', async () => {
    const entry = await import('../src/index.ts');
    expect(new Set(Object.keys(entry))).toStrictEqual(new Set(['GATE_DEFAULTS', 'gate']));
    const defaults: unknown = Reflect.get(entry, 'GATE_DEFAULTS');
    expect(defaults).toStrictEqual({ startOpen: false });
    expect(Object.isFrozen(defaults)).toBe(true);
  });

  it('[gate:4] open releases the waiters in arrival order', async () => {
    const latch = gate();
    const order: number[] = [];
    const first = note(order, 1, latch.wait());
    const second = note(order, 2, latch.wait());
    latch.open();
    await Promise.all([first, second]);
    expect(order).toStrictEqual([1, 2]);
    await expect(latch.wait()).resolves.toBeUndefined();
  });

  it('[B-Latch-coreconc02-03] [regression] open then close releases only the earlier wait', async () => {
    const latch = gate();
    const before = settledProbe(latch.wait());
    latch.open();
    latch.close();
    const after = settledProbe(latch.wait());
    await flush();
    expect([before.isDone(), after.isDone(), latch.closed]).toStrictEqual([true, false, true]);
  });

  it('[B-Latch-coreconc02-01] [regression] pulse releases only the earlier wait', async () => {
    const latch = gate();
    const before = settledProbe(latch.wait());
    latch.pulse();
    const after = settledProbe(latch.wait());
    await flush();
    expect([before.isDone(), after.isDone(), latch.closed]).toStrictEqual([true, false, true]);
  });

  it('[B-Latch-coreconc02-04] [regression] two pulses release two waits once each', async () => {
    const latch = gate();
    const order: number[] = [];
    const first = note(order, 1, latch.wait());
    latch.pulse();
    const second = note(order, 2, latch.wait());
    latch.pulse();
    await Promise.all([first, second]);
    await flush();
    expect(order).toStrictEqual([1, 2]);
    expect(latch.closed).toBe(true);
  });

  it('[B-Latch-coreconc02-05] [regression] a wake-up does not leak into a wait after a close', async () => {
    const latch = gate();
    const later: { readonly isDone: () => boolean }[] = [];
    const resumed = async (): Promise<void> => {
      await latch.wait();
      latch.close();
      later.push(settledProbe(latch.wait()));
    };
    const first = settledProbe(resumed());
    latch.pulse();
    latch.open();
    await flush();
    expect(first.isDone()).toBe(true);
    expect(later.map((probe) => probe.isDone())).toStrictEqual([false]);
    expect(latch.closed).toBe(true);
  });

  it('[B-Latch-coreconc02-06] [regression] an abort removes the waiter and its listener', async () => {
    const latch = gate();
    const aborted = abortController();
    const released = abortController();
    const reason = new Error('stop');
    const order: number[] = [];
    const first = note(order, 1, latch.wait({ signal: aborted.signal }));
    const second = settledProbe(latch.wait());
    expect(getEventListeners(aborted.signal, 'abort')).toHaveLength(1);
    aborted.abort(reason);
    expect(getEventListeners(aborted.signal, 'abort')).toHaveLength(0);
    await expect(first).rejects.toBe(reason);
    expect(order).toStrictEqual([]);
    expect([second.isDone(), latch.closed]).toStrictEqual([false, true]);
    const third = latch.wait({ signal: released.signal });
    latch.pulse();
    expect(getEventListeners(released.signal, 'abort')).toHaveLength(0);
    released.abort(reason);
    await expect(third).resolves.toBeUndefined();
    expect(second.isDone()).toBe(true);
  });

  it('[gate:9] an abort wins over a pulse from an earlier abort listener', async () => {
    const latch = gate();
    const controller = abortController();
    const reason = new Error('stop');
    const order: number[] = [];
    onAbort(controller.signal, latch.pulse);
    const cancelled = note(order, 1, latch.wait({ signal: controller.signal }));
    const plain = note(order, 2, latch.wait());
    controller.abort(reason);
    expect(getEventListeners(controller.signal, 'abort')).toHaveLength(0);
    await expect(cancelled).rejects.toBe(reason);
    await expect(plain).resolves.toBeUndefined();
    expect(order).toStrictEqual([2]);
    expect(latch.closed).toBe(true);
  });

  it('[gate:10] pulse on an open gate closes it', async () => {
    const latch = gate({ startOpen: true });
    latch.open();
    expect(latch.closed).toBe(false);
    latch.pulse();
    expect(latch.closed).toBe(true);
    latch.close();
    expect(latch.closed).toBe(true);
    const pending = settledProbe(latch.wait());
    await flush();
    expect(pending.isDone()).toBe(false);
    latch.open();
    await flush();
    expect(pending.isDone()).toBe(true);
  });

  it('[gate:11] an aborted signal rejects at once and adds no waiter', async () => {
    const signal = AbortSignal.abort('gone');
    const adds = countAbortAdds(signal);
    const unhandled = await collectUnhandled(async () => {
      for (const latch of [gate({ startOpen: true }), gate()]) {
        await expect(latch.wait({ signal })).rejects.toBe('gone');
        expect(adds()).toBe(0);
        expect(getEventListeners(signal, 'abort')).toHaveLength(0);
        latch.open();
      }
    });
    expect(unhandled).toStrictEqual([]);
  });

  it('[gate:19] [regression] a hostile options object fails only the call that reads it', async () => {
    const boom = new Error('getter');
    const hostile = {
      get startOpen(): boolean {
        return panic(boom);
      },
    };
    expect(await thrownBy(() => gate(hostile))).toBe(boom);
    let reads = 0;
    const firstSignal = AbortSignal.abort('first');
    const waitOptions = {
      get signal(): AbortSignal {
        reads += 1;
        return reads === 1 ? firstSignal : panic(boom);
      },
    };
    const latch = gate();
    await expect(latch.wait(waitOptions)).rejects.toBe('first');
    let registrationStarted = false;
    const later = waitDuring(
      latch,
      () => {
        registrationStarted = true;
      },
      waitOptions,
    );
    await expect(later.pending).rejects.toBe(boom);
    expect(registrationStarted).toBe(false);
    expect(getEventListeners(firstSignal, 'abort')).toHaveLength(0);
    expect(reads).toBe(2);
    const plain = settledProbe(latch.wait());
    latch.pulse();
    await flush();
    expect(plain.isDone()).toBe(true);
  });

  it('[GATE-3844-1] [regression] wait reads signal once and uses the first signal', async () => {
    const firstController = abortController();
    const secondController = abortController();
    let reads = 0;
    const options = {
      get signal(): AbortSignal {
        reads += 1;
        return reads === 1 ? firstController.signal : secondController.signal;
      },
    };
    const latch = gate();
    const reason = new Error('first signal');
    const pending = run(
      airlock<unknown>({ classify: (error) => error })(async () => latch.wait(options)),
    );
    const state = settledProbe(pending);
    expect(reads).toBe(1);
    expect(getEventListeners(firstController.signal, 'abort')).toHaveLength(1);
    expect(getEventListeners(secondController.signal, 'abort')).toHaveLength(0);

    secondController.abort(new Error('second signal'));
    await flush();
    expect(state.isDone()).toBe(false);
    expect([reads, getEventListeners(firstController.signal, 'abort').length]).toStrictEqual([
      1, 1,
    ]);

    firstController.abort(reason);
    expect(await pending).toStrictEqual({ kind: 'failure', error: reason });
    expect([reads, getEventListeners(firstController.signal, 'abort').length]).toStrictEqual([
      1, 0,
    ]);
  });

  it.each([
    [0, 'open'],
    [0, 'pulse'],
    [1, 'open'],
    [1, 'pulse'],
    [2, 'open'],
    [2, 'pulse'],
  ] as const)(
    '[gate:23] [regression] %i abort events on a live signal leave the waits for %s',
    async (times, release) => {
      const latch = gate();
      const controller = abortController();
      const { signal } = controller;
      const order: number[] = [];
      const waits = [1, 2].map(async (label) => note(order, label, latch.wait({ signal })));
      waits.push(note(order, 3, latch.wait()));
      dispatchAborts(signal, times);
      await flush();
      expect(order).toStrictEqual([]);
      expect(getEventListeners(signal, 'abort')).toHaveLength(2);
      latch[release]();
      expect(getEventListeners(signal, 'abort')).toHaveLength(0);
      controller.abort(new Error('late'));
      await Promise.all(waits);
      expect(order).toStrictEqual([1, 2, 3]);
      expect(latch.closed).toBe(release === 'pulse');
    },
  );

  it.each([0, 1, 2])(
    '[gate:24] [regression] a real abort after %i abort events rejects each wait with its reason',
    async (times) => {
      const latch = gate();
      const controller = abortController();
      const { signal } = controller;
      const reason = new Error('stop');
      const cancelled = [1, 2].map(async () => latch.wait({ signal }));
      const pending = latch.wait();
      const plain = settledProbe(pending);
      dispatchAborts(signal, times);
      controller.abort(reason);
      expect(getEventListeners(signal, 'abort')).toHaveLength(0);
      const ended = await Promise.allSettled(cancelled);
      const kept = ended.map((end) => end.status === 'rejected' && end.reason === reason);
      expect(kept).toStrictEqual([true, true]);
      expect([plain.isDone(), latch.closed]).toStrictEqual([false, true]);
      latch.open();
      await flush();
      expect(plain.isDone()).toBe(true);
      await expect(pending).resolves.toBeUndefined();
    },
  );

  it('[gate:27] an abort while a wait registers rejects with its reason and leaves no waiter', async () => {
    const latch = gate();
    const controller = abortController();
    const { signal } = controller;
    const reason = new Error('stop');
    const pending = latch.wait();
    const plain = settledProbe(pending);
    const abort = (): void => {
      controller.abort(reason);
    };
    const late = waitDuring(latch, abort, { signal });
    await flush();
    expect(late.isDone()).toBe(true);
    await expect(late.pending).rejects.toBe(reason);
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
    expect([plain.isDone(), latch.closed]).toStrictEqual([false, true]);
    latch.open();
    await flush();
    expect(plain.isDone()).toBe(true);
    await expect(pending).resolves.toBeUndefined();
  });

  it('[gate:28] an open while a wait registers lets that wait pass', async () => {
    const latch = gate();
    const { signal } = abortController();
    const kinds: readonly GateWaitOptions[] = [{}, { signal }];
    for (const options of kinds) {
      latch.close();
      const pending = latch.wait();
      const earlier = settledProbe(pending);
      const late = waitDuring(latch, latch.open, options);
      await flush();
      expect([earlier.isDone(), late.isDone(), latch.closed]).toStrictEqual([true, true, false]);
      await expect(pending).resolves.toBeUndefined();
      await expect(late.pending).resolves.toBeUndefined();
    }
    expect(getEventListeners(signal, 'abort')).toHaveLength(0);
  });

  it('[gate:29] [regression] a pulse while a wait registers leaves that wait for the next release', async () => {
    const latch = gate();
    const pending = latch.wait();
    const earlier = settledProbe(pending);
    const late = waitDuring(latch, latch.pulse);
    await flush();
    expect([earlier.isDone(), late.isDone(), latch.closed]).toStrictEqual([true, false, true]);
    await expect(pending).resolves.toBeUndefined();
    latch.pulse();
    await flush();
    expect(late.isDone()).toBe(true);
    await expect(late.pending).resolves.toBeUndefined();
  });
});
