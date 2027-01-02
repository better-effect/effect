import { afterEach, describe, expect, it } from '@rstest/core';
import { HOST_START, controlledHost, drain } from './support/controlled-host.ts';
import {
  activeTimeouts,
  afterTask,
  deadline,
  hostWait,
  nextTask,
  trackTimers,
} from './support/host-timers.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { flush, onAbort } from './support/ops.ts';
import { countAbortAdds, observe } from './support/probes.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

const noop = (): void => {};

const installed: { readonly restore: () => void }[] = [];

function installing<Probe extends { readonly restore: () => void }>(probe: Probe): Probe {
  installed.push(probe);
  return probe;
}

afterEach(() => {
  for (const probe of installed.splice(0)) probe.restore();
});

describe('kernel/support-clock-helpers', () => {
  it('[new] controlledHost records a timer made while installed and does not run it', async () => {
    const host = installing(controlledHost());
    let calls = 0;
    setTimeout(() => {
      calls += 1;
    }, 5);
    await drain();
    expect(host.delays()).toStrictEqual([5]);
    expect(host.live()).toBe(1);
    expect(calls).toBe(0);
  });

  it('[new] controlledHost fireOnTime runs the newest callback after the reading moved by its delay', async () => {
    const host = installing(controlledHost());
    const readings: number[] = [];
    setTimeout(() => {
      readings.push(performance.now());
    }, 40);
    expect(performance.now()).toBe(HOST_START);
    await host.fireOnTime();
    expect(readings).toStrictEqual([HOST_START + 40]);
    expect(host.live()).toBe(0);
    expect(host.timers.map((timer) => timer.state)).toStrictEqual(['fired']);
  });

  it('[new] controlledHost fireAt sets the reading to the start plus the elapsed time', async () => {
    const host = installing(controlledHost());
    const readings: number[] = [];
    setTimeout(() => {
      readings.push(performance.now());
    }, 10);
    await host.fireAt(123);
    expect(readings).toStrictEqual([HOST_START + 123]);
    expect(performance.now()).toBe(HOST_START + 123);
  });

  it('[new] controlledHost leaves the reading where it was for a delay of 0 or NaN', async () => {
    const host = installing(controlledHost());
    const readings: number[] = [];
    const read = (): void => {
      readings.push(performance.now());
    };
    setTimeout(read, 30);
    await host.fireOnTime();
    setTimeout(read, 0);
    await host.fireOnTime();
    setTimeout(read, Number.NaN);
    await host.fireOnTime();
    expect(readings).toStrictEqual([HOST_START + 30, HOST_START + 30, HOST_START + 30]);
  });

  it('[new] controlledHost marks a live timer cleared and leaves a fired timer fired', async () => {
    const host = installing(controlledHost());
    const dropped = setTimeout(noop, 10);
    const kept = setTimeout(noop, 20);
    clearTimeout(dropped);
    expect(host.timers.map((timer) => timer.state)).toStrictEqual(['cleared', 'live']);
    expect(host.live()).toBe(1);
    await host.fireOnTime();
    clearTimeout(kept);
    expect(host.timers.map((timer) => timer.state)).toStrictEqual(['cleared', 'fired']);
  });

  it('[new] controlledHost restore puts back setTimeout, clearTimeout and performance.now', () => {
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const host = controlledHost();
    expect(globalThis.setTimeout).not.toBe(realSet);
    expect(globalThis.clearTimeout).not.toBe(realClear);
    expect(performance.now()).toBe(HOST_START);
    host.restore();
    expect(globalThis.setTimeout).toBe(realSet);
    expect(globalThis.clearTimeout).toBe(realClear);
    expect(performance.now()).not.toBe(HOST_START);
  });

  it('[new] controlledHost fireOnTime and fireAt reject when no timer is live', async () => {
    const host = installing(controlledHost());
    await expect(host.fireOnTime()).rejects.toThrow('no live timer to fire');
    await expect(host.fireAt(5)).rejects.toThrow('no live timer to fire');
    const dropped = setTimeout(noop, 10);
    clearTimeout(dropped);
    await expect(host.fireOnTime()).rejects.toThrow('no live timer to fire');
  });

  it('[new] drain lets a chain of 40 chained promise continuations finish before it resolves', async () => {
    const chain = async (): Promise<void> => {
      for (let turn = 0; turn < 40; turn += 1) {
        await Promise.resolve();
      }
    };
    const chained = settledProbe(chain());
    expect(chained.isDone()).toBe(false);
    await drain();
    expect(chained.isDone()).toBe(true);
  });

  it('[new] trackTimers counts every timer made and drops a timer from live when it fires or is cleared', async () => {
    const timers = trackTimers();
    try {
      const cleared = setTimeout(noop, 60_000);
      expect(timers.created()).toBe(1);
      expect(timers.live()).toBe(1);
      clearTimeout(cleared);
      expect(timers.live()).toBe(0);
      const fired = deferred<undefined>();
      setTimeout(() => {
        fired.resolve(undefined);
      }, 0);
      expect(timers.created()).toBe(2);
      expect(timers.live()).toBe(1);
      await fired.promise;
      expect(timers.live()).toBe(0);
      expect(timers.created()).toBe(2);
    } finally {
      timers.restore();
    }
  });

  it('[new] trackTimers keeps live correct when a handle is cleared twice or undefined is cleared', () => {
    const timers = trackTimers();
    try {
      const first = setTimeout(noop, 60_000);
      const second = setTimeout(noop, 60_000);
      clearTimeout(first);
      clearTimeout(first);
      expect(timers.live()).toBe(1);
      clearTimeout(undefined);
      expect(timers.live()).toBe(1);
      clearTimeout(second);
      expect(timers.live()).toBe(0);
      expect(timers.created()).toBe(2);
    } finally {
      timers.restore();
    }
  });

  it('[new] trackTimers restore puts back setTimeout and clearTimeout', () => {
    const realSet = globalThis.setTimeout;
    const realClear = globalThis.clearTimeout;
    const timers = trackTimers();
    expect(globalThis.setTimeout).not.toBe(realSet);
    expect(globalThis.clearTimeout).not.toBe(realClear);
    timers.restore();
    expect(globalThis.setTimeout).toBe(realSet);
    expect(globalThis.clearTimeout).toBe(realClear);
  });

  it('[new] afterTask runs its function once after a promise continuation, and nextTask resolves after that queued task', async () => {
    const log: string[] = [];
    afterTask(() => {
      log.push('task');
    });
    await Promise.resolve();
    log.push('continuation');
    expect(log).toStrictEqual(['continuation']);
    await nextTask();
    expect(log).toStrictEqual(['continuation', 'task']);
    await nextTask();
    expect(log).toStrictEqual(['continuation', 'task']);
  });

  it('[new] activeTimeouts counts a pending timeout and goes back after it fired or was cleared', async () => {
    const before = activeTimeouts();
    const cleared = setTimeout(noop, 60_000);
    expect(activeTimeouts()).toBe(before + 1);
    clearTimeout(cleared);
    expect(activeTimeouts()).toBe(before);
    afterTask(noop);
    expect(activeTimeouts()).toBe(before + 1);
    await nextTask();
    expect(activeTimeouts()).toBe(before);
  });

  it('[HTW-01] [regression] nextTask arms one timer of the global setTimeout, and trackTimers drops it when it fires', async () => {
    const timers = installing(trackTimers());
    const pending = nextTask();
    expect(timers.created()).toBe(1);
    expect(timers.live()).toBe(1);
    await pending;
    expect(timers.live()).toBe(0);
  });

  it('[HTW-02] [regression] hostWait stays pending until a timer of its own delay fires', async () => {
    const host = installing(controlledHost());
    const readWait = observe(hostWait(30));
    await drain();
    expect(host.delays()).toStrictEqual([30]);
    expect(readWait()).toStrictEqual({ state: 'pending' });
    await host.fireOnTime();
    expect(readWait()).toStrictEqual({ state: 'resolved', value: undefined });
  });

  it('[HTW-03] [regression] deadline gives the value of a promise that settles first and clears its timer', async () => {
    const host = installing(controlledHost());
    const held = deferred<number>();
    const readResult = observe(deadline(held.promise, 50));
    expect(host.delays()).toStrictEqual([50]);
    held.resolve(7);
    await drain();
    expect(readResult()).toStrictEqual({ state: 'resolved', value: 7 });
    expect(host.timers.map((timer) => timer.state)).toStrictEqual(['cleared']);
  });

  it('[HTW-04] [regression] deadline gives undefined once its limit passes', async () => {
    const host = installing(controlledHost());
    const held = deferred<number>();
    const readResult = observe(deadline(held.promise, 50));
    await drain();
    expect(readResult()).toStrictEqual({ state: 'pending' });
    await host.fireOnTime();
    expect(readResult()).toStrictEqual({ state: 'resolved', value: undefined });
    expect(host.live()).toBe(0);
  });

  it('[HTW-05] [regression] deadline passes a rejection through and clears its timer', async () => {
    const host = installing(controlledHost());
    const held = deferred<number>();
    const readResult = observe(deadline(held.promise, 50));
    const reason = { code: 'no' };
    held.reject(reason);
    await drain();
    const seen = readResult();
    expect(seen.state).toBe('rejected');
    expect(seen.state === 'rejected' ? seen.reason : undefined).toBe(reason);
    expect(host.timers.map((timer) => timer.state)).toStrictEqual(['cleared']);
  });

  it('[new] observe reads pending, then resolved with the value, then rejected with the reason', async () => {
    const resolving = deferred<number>();
    const readResolving = observe(resolving.promise);
    expect(readResolving()).toStrictEqual({ state: 'pending' });
    resolving.resolve(7);
    await resolving.promise;
    expect(readResolving()).toStrictEqual({ state: 'resolved', value: 7 });

    const rejecting = deferred<number>();
    const readRejecting = observe(rejecting.promise);
    const reason = { code: 'no' };
    expect(readRejecting()).toStrictEqual({ state: 'pending' });
    rejecting.reject(reason);
    await expect(rejecting.promise).rejects.toBe(reason);
    const seen = readRejecting();
    expect(seen.state).toBe('rejected');
    expect(seen.state === 'rejected' ? seen.reason : undefined).toBe(reason);
  });

  it('[new] observe reads a rejection with undefined as rejected and creates no unhandled rejection', async () => {
    const rejecting = deferred<number>();
    const readRejecting = observe(rejecting.promise);
    const unhandled = await collectUnhandled(async () => {
      rejecting.reject(undefined);
      await flush();
    });
    expect(unhandled).toStrictEqual([]);
    expect(readRejecting()).toStrictEqual({ state: 'rejected', reason: undefined });
  });

  it('[new] countAbortAdds counts only abort listeners added after the call and the listener still fires', () => {
    const controller = abortController();
    onAbort(controller.signal, noop);
    const adds = countAbortAdds(controller.signal);
    expect(adds()).toBe(0);
    let fired = 0;
    onAbort(controller.signal, () => {
      fired += 1;
    });
    onAbort(controller.signal, noop);
    expect(adds()).toBe(2);
    controller.abort('halt');
    expect(fired).toBe(1);
  });

  it('[new] countAbortAdds does not count a listener of another event type', () => {
    const controller = abortController();
    const adds = countAbortAdds(controller.signal);
    controller.signal.addEventListener('other', noop);
    expect(adds()).toBe(0);
    onAbort(controller.signal, noop);
    expect(adds()).toBe(1);
  });

  it('[new] countAbortAdds counts 0 for a signal that is already aborted when nothing is added', () => {
    const controller = abortController();
    controller.abort('done');
    const adds = countAbortAdds(controller.signal);
    expect(controller.signal.aborted).toBe(true);
    expect(adds()).toBe(0);
  });
});
