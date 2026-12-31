import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { scope } from '../src/scope.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { flushAll, reasonOf, spy } from './support/ops.ts';
import { thenableOf } from './support/thenable.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

const classify = (cause: unknown) => ({ cause });

describe('kernel/airlock abandonOnAbort', () => {
  it('[AAW-01] abort ends a pending call with the original reason before a late value', async () => {
    const controller = abortController();
    const { signal } = controller;
    const before = abortListenerCount(signal);
    const gate = deferred<number>();
    const reason = { stop: true };
    const wrap = airlock({ classify, abandonOnAbort: true });
    const running = run(
      wrap(async () => gate.promise),
      {},
      { signal },
    );
    const probe = settledProbe(running);
    await flushAll();
    expect(probe.isDone()).toBe(false);
    controller.abort(reason);
    await flushAll();
    expect(probe.isDone()).toBe(true);
    expect(reasonOf(await running)).toBe(reason);
    expect(abortListenerCount(signal)).toBe(before);
    gate.resolve(42);
    await flushAll();
    expect(reasonOf(await running)).toBe(reason);
  });

  it('[AAW-02] a late rejection is handled without classification or retry', async () => {
    const controller = abortController();
    const { signal } = controller;
    const reason = { stop: true };
    const gate = deferred<number>();
    const call = spy(async () => gate.promise);
    const mapped = spy(classify);
    const wrap = airlock({ classify: mapped.fn, abandonOnAbort: true });
    const seen = await collectUnhandled(async () => {
      const running = run(wrap(call.fn), {}, { signal });
      const probe = settledProbe(running);
      await flushAll();
      controller.abort(reason);
      await flushAll();
      const ended = probe.isDone();
      gate.reject(new TypeError('late'));
      await flushAll();
      expect(ended).toBe(true);
      expect(reasonOf(await running)).toBe(reason);
    });
    expect(seen).toStrictEqual([]);
    expect(mapped.calls).toStrictEqual([]);
    expect(call.calls).toStrictEqual([[signal]]);
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[AAW-03] every attempt removes its listener before the next call or return', async () => {
    const controller = abortController();
    const { signal } = controller;
    const gate = deferred<number>();
    const counts: number[] = [];
    const wrap = airlock({
      classify,
      abandonOnAbort: true,
      retryOnError: () => true,
      times: 1,
      delay: 0,
    });
    const target = wrap(() => {
      counts.push(abortListenerCount(signal));
      return counts.length === 1 ? gate.promise : thenableOf(7);
    });
    const running = run(target, {}, { signal });
    await flushAll();
    const pending = abortListenerCount(signal);
    gate.reject('retry');
    expect(await running).toStrictEqual({ kind: 'ok', value: 7 });
    expect(counts).toStrictEqual([0, 0]);
    expect(abortListenerCount(signal)).toBe(0);
    expect(pending).toBe(1);
  });

  it('[AAW-04] the option is read once and the same door serves independent runs', async () => {
    let reads = 0;
    const wrap = airlock({
      classify,
      get abandonOnAbort() {
        reads += 1;
        return reads === 1;
      },
    });
    expect(reads).toBe(1);
    const gate = deferred<number>();
    const left = abortController();
    const right = abortController();
    const target = wrap(async () => gate.promise);
    const first = run(target, {}, { signal: left.signal });
    const second = run(target, {}, { signal: right.signal });
    const probe = settledProbe(first);
    const other = settledProbe(second);
    await flushAll();
    left.abort('left');
    await flushAll();
    expect(probe.isDone()).toBe(true);
    expect(other.isDone()).toBe(false);
    gate.resolve(9);
    expect(reasonOf(await first)).toBe('left');
    expect(await second).toStrictEqual({ kind: 'ok', value: 9 });
    expect(reads).toBe(1);
  });

  it('[AAW-05] [regression] false keeps waiting and classifies a late failure', async () => {
    const controller = abortController();
    const { signal } = controller;
    const gate = deferred<number>();
    const wrap = airlock({ classify, abandonOnAbort: false });
    const running = run(
      wrap(async () => gate.promise),
      {},
      { signal },
    );
    const probe = settledProbe(running);
    await flushAll();
    controller.abort('stop');
    await flushAll();
    expect(probe.isDone()).toBe(false);
    gate.reject('late');
    expect(await running).toStrictEqual({
      kind: 'failure',
      error: { cause: 'late' },
      errors: ['stop'],
    });
  });

  it('[AAW-06] an aborted child answers early while its scope joins the foreign work', async () => {
    const gate = deferred<number>();
    const wrap = airlock({ classify, abandonOnAbort: true });
    const child = wrap(async () => gate.promise);
    const done = deferred<unknown>();
    const started = deferred<undefined>();
    const running = run(
      scope<number, ReturnType<typeof classify>>(
        async (group) => {
          const task = group.spawn(child);
          task.abort('stop');
          started.resolve(undefined);
          done.resolve(await task.done);
          return 1;
        },
        { onExit: 'join' },
      ),
    );
    const joined = settledProbe(running);
    const answered = settledProbe(done.promise);
    await started.promise;
    await flushAll();
    const early = answered.isDone();
    const closed = joined.isDone();
    gate.reject('late');
    await flushAll();
    expect(early).toBe(true);
    expect(closed).toBe(false);
    expect(await done.promise).toStrictEqual({ kind: 'aborted', reason: 'stop' });
    expect(await running).toStrictEqual({ kind: 'ok', value: 1 });
  });

  it('[AAW-07] abort inside the call keeps its returned rejection handled', async () => {
    const controller = abortController();
    const { signal } = controller;
    const mapped = spy(classify);
    const wrap = airlock({ classify: mapped.fn, abandonOnAbort: true });
    const target = wrap(async () => {
      controller.abort('inside');
      return Promise.reject(new TypeError('late'));
    });
    const seen = await collectUnhandled(async () => {
      expect(await run(target, {}, { signal })).toStrictEqual({
        kind: 'aborted',
        reason: 'inside',
      });
    });
    expect(seen).toStrictEqual([]);
    expect(mapped.calls).toStrictEqual([]);
    expect(abortListenerCount(signal)).toBe(0);
  });
});
