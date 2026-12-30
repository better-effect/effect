import { describe, expect, it } from '@rstest/core';
import { onAborted } from '../src/internal/context.ts';
import { panic } from '../src/panic.ts';
import { settleSync } from '../src/settle-sync.ts';
import { abortController } from './support/abort-controller.ts';
import { abortListenerCount } from './support/listeners.ts';
import { spy } from './support/ops.ts';
import { countAbortAdds } from './support/probes.ts';

describe('kernel/on-aborted', () => {
  it('[KOA-01] a real abort removes the listener and then runs the callback once @DL-191', () => {
    const controller = abortController();
    const { signal } = controller;
    const reason = new Error('stop');
    const seen: unknown[] = [];
    onAborted(signal, () => {
      seen.push(signal.reason, abortListenerCount(signal));
    });
    expect(abortListenerCount(signal)).toBe(1);
    controller.abort(reason);
    expect(seen).toStrictEqual([reason, 0]);
  });

  it('[KOA-02] an abort event on a live signal runs no callback and keeps each listener @DL-191', () => {
    const controller = abortController();
    const { signal } = controller;
    const first = spy(() => undefined);
    const second = spy(() => undefined);
    onAborted(signal, first.fn);
    onAborted(signal, second.fn);
    signal.dispatchEvent(new Event('abort'));
    signal.dispatchEvent(new Event('abort'));
    expect([first.calls.length, second.calls.length]).toStrictEqual([0, 0]);
    expect(abortListenerCount(signal)).toBe(2);
    controller.abort();
    expect([first.calls.length, second.calls.length]).toStrictEqual([1, 1]);
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[KOA-03] the returned function stops the listening, also when it runs twice @DL-191', () => {
    const controller = abortController();
    const callback = spy(() => undefined);
    const stop = onAborted(controller.signal, callback.fn);
    stop();
    stop();
    expect(abortListenerCount(controller.signal)).toBe(0);
    controller.abort();
    expect(callback.calls).toHaveLength(0);
  });

  it('[KOA-04] a signal that is already aborted runs the callback at once and gets no listener @DL-191', () => {
    const signal = AbortSignal.abort('gone');
    const adds = countAbortAdds(signal);
    const callback = spy(() => undefined);
    onAborted(signal, callback.fn);
    expect(callback.calls).toHaveLength(1);
    expect(adds()).toBe(0);
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[KOA-05] with no signal nothing runs and the returned function does nothing @DL-191', () => {
    const callback = spy(() => undefined);
    const stop = onAborted(undefined, callback.fn);
    stop();
    expect(callback.calls).toHaveLength(0);
  });

  it('[KOA-06] a registration that throws removes its listener and passes the same error on @DL-191', () => {
    const controller = abortController();
    const { signal } = controller;
    const error = new Error('no registration');
    const original = signal.addEventListener.bind(signal);
    Reflect.set(
      signal,
      'addEventListener',
      (...args: Parameters<AbortSignal['addEventListener']>) => {
        original(...args);
        panic(error);
      },
    );
    const callback = spy(() => undefined);
    const settled = settleSync(() => onAborted(signal, callback.fn));
    expect(settled.kind === 'defect' ? settled.defect : undefined).toBe(error);
    expect(abortListenerCount(signal)).toBe(0);
    controller.abort();
    expect(callback.calls).toHaveLength(0);
  });
});
