import { ok } from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { failureOf, flush, flushAll, spy, untilAborted } from './support/ops.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

const TURNS = 10;

async function withGate<T>(body: (gate: ReturnType<typeof deferred<T>>) => Promise<void>, open: T) {
  const gate = deferred<T>();
  try {
    await body(gate);
  } finally {
    gate.resolve(open);
  }
}

describe('core/airlock', () => {
  it("[B-Effect-coreconc01-13] the call receives the run's own signal", async () => {
    const controller = abortController();
    const pg = airlock({ classify: toQueryFailed });
    const outcome = await run(
      pg(async (signal) => Promise.resolve(signal)),
      {},
      { signal: controller.signal },
    );
    expect(outcome.kind === 'ok' && outcome.value === controller.signal).toBe(true);
  });

  it('[B-Effect-coreconc01-13] no AbortController is allocated per call', async () => {
    const original = globalThis.AbortController;
    let constructed = 0;
    class Counting extends original {
      constructor() {
        super();
        constructed += 1;
      }
    }
    const given = abortController();
    globalThis.AbortController = Counting;
    try {
      const target = airlock({ classify: toQueryFailed })(async () => Promise.resolve(1));
      for (let index = 0; index < 3; index += 1) {
        await run(target, {}, { signal: given.signal });
      }
      await run(target);
    } finally {
      globalThis.AbortController = original;
    }
    expect(constructed).toBe(0);
  });

  it('[B-Effect-coreconc01-13] aborting the run flips the signal while the call is pending', async () => {
    await withGate<number>(async (gate) => {
      let recorded: AbortSignal | undefined;
      const reason = new Error('R');
      const pg = airlock({ classify: toQueryFailed });
      const controller = abortController();
      const running = run(
        pg(async (signal) => {
          recorded = signal;
          return gate.promise;
        }),
        {},
        { signal: controller.signal },
      );
      await flush();
      controller.abort(reason);
      expect(recorded?.aborted).toBe(true);
      expect(Object.is(recorded?.reason, reason)).toBe(true);
      gate.resolve(1);
      expect(await running).toEqual({ kind: 'aborted', reason });
    }, 0);
  }, 5000);

  it('[B-Effect-coreconc01-61] after an abort the airlock waits for the call to settle, then ends aborted with the reason', async () => {
    await withGate<number>(async (gate) => {
      const reason = new Error('R');
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      const controller = abortController();
      const running = run(
        pg(async () => gate.promise),
        {},
        { signal: controller.signal },
      );
      const state = settledProbe(running);
      await flush();
      controller.abort(reason);
      await flushAll(TURNS);
      expect(state.isDone()).toBe(false);
      gate.resolve(99);
      const outcome = await running;
      expect(outcome).toEqual({ kind: 'aborted', reason });
      expect(outcome.kind === 'aborted' && outcome.reason === reason).toBe(true);
      expect(classify.calls).toHaveLength(0);
    }, 0);
  }, 5000);

  it('[B-Effect-coreconc01-61] a call that honours the signal ends the op aborted as soon as it rejects with the reason', async () => {
    const reason = new Error('R');
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    const controller = abortController();
    const running = run(
      pg(async (signal) => untilAborted(signal)),
      {},
      { signal: controller.signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(classify.calls).toHaveLength(0);
  }, 5000);

  it('[B-Effect-coreconc01-61] a late non-abort rejection after the abort is classified, the failure wins and the reason is errors', async () => {
    await withGate<number>(async (gate) => {
      const reason = new Error('R');
      const late = new Error('late');
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      const controller = abortController();
      const seen = await collectUnhandled(async () => {
        const running = run(
          pg(async () => gate.promise),
          {},
          { signal: controller.signal },
        );
        await flush();
        controller.abort(reason);
        await flush();
        gate.reject(late);
        const outcome = await running;
        expect(outcome.kind).toBe('failure');
        const error = failureOf(outcome);
        expect(error).toBeInstanceOf(QueryFailed);
        expect(Object.is(error.cause, late)).toBe(true);
        ok(outcome.kind === 'failure');
        expect(outcome.errors).toEqual([reason]);
        expect(classify.calls).toHaveLength(1);
      });
      expect(seen).toEqual([]);
    }, 0);
  }, 5000);

  it('[B-Effect-coreconc01-61] an already aborted signal never invokes the call', async () => {
    const reason = new Error('R');
    const call = spy(async () => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const controller = abortController();
    controller.abort(reason);
    const outcome = await run(
      airlock({ classify: classify.fn })(call.fn),
      {},
      { signal: controller.signal },
    );
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[B-Effect-coreconc01-61] the abort listener is removed after settlement', async () => {
    const controller = abortController();
    const { signal } = controller;
    const pg = airlock({ classify: toQueryFailed });
    expect(abortListenerCount(signal)).toBe(0);
    await run(
      pg(async () => Promise.resolve(1)),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(0);
    await run(
      pg(async () => Promise.reject(new Error('x'))),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-61] the abort listener is removed after an abort as well', async () => {
    const controller = abortController();
    const { signal } = controller;
    const reason = new Error('R');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(async (own) => untilAborted(own)),
      {},
      { signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(abortListenerCount(signal)).toBe(0);
  }, 5000);

  it('[B-Effect-coreconc01-61] an abort that is observed before the airlock continues wins over a value already queued', async () => {
    const controller = abortController();
    const reason = new Error('R');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(async () => Promise.resolve(1)),
      {},
      { signal: controller.signal },
    );
    controller.abort(reason);
    const outcome = await running;
    expect(outcome).toEqual({ kind: 'aborted', reason });
    expect(outcome.kind).not.toBe('ok');
  });

  it('[B-Config-coreother01-19] a pending source read that is aborted ends aborted, not as a failure', async () => {
    class ConfigError extends NamedError('ConfigError')<{ cause: unknown }> {}
    const classify = spy((cause: unknown) => new ConfigError({ cause }));
    let received: AbortSignal | undefined;
    const reason = new Error('R');
    const controller = abortController();
    const pg = airlock({ classify: classify.fn });
    const running = run(
      pg(async (signal) => {
        received = signal;
        return untilAborted(signal);
      }),
      {},
      { signal: controller.signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(classify.calls).toHaveLength(0);
    expect(received === controller.signal).toBe(true);
    expect(received?.aborted).toBe(true);
  }, 5000);
});
