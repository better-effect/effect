import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { Slow, guardedCall } from './support/guarded.ts';
import { flush } from './support/ops.ts';
import { settledProbe } from './support/unhandled.ts';

describe('abortController', () => {
  it('[new] two calls give two different controllers', () => {
    expect(abortController()).not.toBe(abortController());
  });

  it('[new] a new controller has a signal that is not aborted', () => {
    expect(abortController().signal.aborted).toBe(false);
  });

  it('[new] aborting one controller with a reason keeps the reason and leaves the other alone', () => {
    const first = abortController();
    const second = abortController();
    const reason = { why: 'stop' };
    first.abort(reason);
    expect(first.signal.aborted).toBe(true);
    expect(first.signal.reason).toBe(reason);
    expect(second.signal.aborted).toBe(false);
  });
});

describe('guardedCall', () => {
  it('[new] a call that returns a promise of 5 gives an ok result with 5', async () => {
    const result = await run(guardedCall(airlock, async () => Promise.resolve(5)));
    expect(result).toStrictEqual({ kind: 'ok', value: 5 });
  });

  it('[new] a call that throws gives a Slow failure that carries the thrown value, without a retry', async () => {
    const thrown = new Error('boom');
    let calls = 0;
    const result = await run(
      guardedCall(airlock, async () => {
        calls += 1;
        return Promise.reject(thrown);
      }),
    );
    expect(result.kind).toBe('failure');
    if (result.kind !== 'failure') return;
    expect(result.error).toBeInstanceOf(Slow);
    expect(result.error.cause).toBe(thrown);
    expect(calls).toBe(1);
  });
});

describe('settledProbe', () => {
  it('[regression] is not done while the promise is pending', async () => {
    const pending = deferred<number>();
    const probe = settledProbe(pending.promise);
    await flush();
    expect(probe.isDone()).toBe(false);
  });

  it('[regression] is done after the promise fulfils', async () => {
    const pending = deferred<number>();
    const probe = settledProbe(pending.promise);
    pending.resolve(1);
    await flush();
    expect(probe.isDone()).toBe(true);
  });

  it('[regression] is done after the promise rejects and the rejection stays handled', async () => {
    const pending = deferred<number>();
    const probe = settledProbe(pending.promise);
    pending.reject({ code: 'no' });
    await flush();
    expect(probe.isDone()).toBe(true);
    await expect(pending.promise).rejects.toStrictEqual({ code: 'no' });
  });
});
