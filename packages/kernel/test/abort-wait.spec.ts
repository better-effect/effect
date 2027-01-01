import { describe, expect, it } from '@rstest/core';
import { waitOrAbort } from '../src/internal/abort-wait.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { early, flushAll, throwNow } from './support/ops.ts';
import { observe } from './support/probes.ts';

async function watchLateRejection(wait: typeof waitOrAbort): Promise<unknown[]> {
  const unhandled: unknown[] = [];
  const note = (reason: unknown): void => {
    unhandled.push(reason);
  };
  const controller = abortController();
  const work = deferred<string>();
  process.on('unhandledRejection', note);
  const waiting = early(wait(work.promise, controller.signal));
  controller.abort('stop');
  await expect(waiting).rejects.toBe('stop');

  work.reject(new Error('too late'));
  await flushAll();
  process.off('unhandledRejection', note);

  return unhandled;
}

describe('kernel/abort-wait', () => {
  it('[KAW-01] the work answers with no signal and with a signal that stays quiet', async () => {
    const { signal } = abortController();

    expect(await waitOrAbort(Promise.resolve('done'), undefined)).toBe('done');
    expect(await waitOrAbort(Promise.resolve('done'), signal)).toBe('done');
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[KAW-02] an abort ends the wait on silent work with the same reason and leaves no listener', async () => {
    const reason = { why: 'stop' };
    const controller = abortController();
    const waiting = early(waitOrAbort(deferred<string>().promise, controller.signal));

    expect(abortListenerCount(controller.signal)).toBe(1);
    controller.abort(reason);

    await expect(waiting).rejects.toBe(reason);
    expect(abortListenerCount(controller.signal)).toBe(0);
  });

  it('[KAW-03] a signal that is already aborted wins over work that is done and over work that has failed', async () => {
    const reason = new Error('cancelled first');
    const late = new Error('store failed later');
    const controller = abortController();
    controller.abort(reason);

    await expect(waitOrAbort(Promise.resolve('done'), controller.signal)).rejects.toBe(reason);
    await expect(waitOrAbort(Promise.reject(late), controller.signal)).rejects.toBe(reason);
  });

  it('[KAW-04] work that fails before an abort passes its own error and leaves no listener', async () => {
    const error = new Error('store is down');
    const { signal } = abortController();
    const work = deferred<string>();
    const waiting = early(waitOrAbort(work.promise, signal));
    work.reject(error);

    await expect(waiting).rejects.toBe(error);
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[KAW-05] work that fails after the abort is no unhandled rejection', async () => {
    const before = process.listeners('unhandledRejection');

    expect(await watchLateRejection(waitOrAbort)).toStrictEqual([]);
    expect(process.listeners('unhandledRejection')).toStrictEqual(before);
  });

  it('[KAW-08] a wait that throws at once keeps its error and leaves no rejection listener', async () => {
    const failure = new Error('wait threw');
    const before = process.listeners('unhandledRejection');

    await expect(watchLateRejection(() => throwNow(failure))).rejects.toBe(failure);
    expect(process.listeners('unhandledRejection')).toStrictEqual(before);
  });

  it('[KAW-09] a failed assertion on the abort reason is seen and leaves no rejection listener', async () => {
    const before = process.listeners('unhandledRejection');

    await expect(
      watchLateRejection(async () => Promise.reject(new Error('wrong reason'))),
    ).rejects.toThrow('wrong reason');
    expect(process.listeners('unhandledRejection')).toStrictEqual(before);
  });

  it('[KAW-06] an abort wins over work that fails right after it in the same turn', async () => {
    const reason = new Error('cancelled first');
    const controller = abortController();
    const work = deferred<string>();
    const waiting = early(waitOrAbort(work.promise, controller.signal));
    controller.abort(reason);
    work.reject(new Error('store failed later'));

    await expect(waiting).rejects.toBe(reason);
  });

  it('[KAW-07] work that fails right before an abort in the same turn passes its own error', async () => {
    const error = new Error('store failed first');
    const controller = abortController();
    const work = deferred<string>();
    const waiting = early(waitOrAbort(work.promise, controller.signal));
    work.reject(error);
    controller.abort(new Error('cancelled later'));

    await expect(waiting).rejects.toBe(error);
  });

  it('[KAW-267-1] an abort event on a live signal keeps the wait, and a later abort ends it', async () => {
    const reason = new Error('left');
    const controller = abortController();
    const { signal } = controller;
    const waiting = early(waitOrAbort(deferred<string>().promise, signal));
    const seen = observe(waiting);

    signal.dispatchEvent(new Event('abort'));
    await flushAll();
    signal.dispatchEvent(new Event('abort'));
    await flushAll();
    expect(seen()).toStrictEqual({ state: 'pending' });
    expect(abortListenerCount(signal)).toBe(1);

    controller.abort(reason);
    await flushAll();
    expect(seen().state).toBe('rejected');
    await expect(waiting).rejects.toBe(reason);
    expect(abortListenerCount(signal)).toBe(0);
  });
});
