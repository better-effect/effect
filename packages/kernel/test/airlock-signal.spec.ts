import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import { deferred } from './support/deferred.ts';
import { abortListenerCount } from './support/listeners.ts';
import { flush, spy, untilAborted } from './support/ops.ts';

class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

const TURNS = 10;

async function turns(): Promise<void> {
  for (let i = 0; i < TURNS; i += 1) {
    await flush();
  }
}

function track(promise: Promise<unknown>): { readonly settled: () => boolean } {
  let done = false;
  const finish = (): void => {
    done = true;
  };
  promise.then(finish, finish);
  return { settled: () => done };
}

async function watchUnhandled(body: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await body();
    await flush();
  } finally {
    process.off('unhandledRejection', record);
  }
  return seen;
}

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
    const controller = new AbortController();
    const pg = airlock({ classify: toQueryFailed });
    const outcome = await run(
      pg((signal) => Promise.resolve(signal)),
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
    const given = new original();
    globalThis.AbortController = Counting;
    try {
      const target = airlock({ classify: toQueryFailed })(() => Promise.resolve(1));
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
      const controller = new AbortController();
      const running = run(
        pg((signal) => {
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
      const controller = new AbortController();
      const running = run(
        pg(() => gate.promise),
        {},
        { signal: controller.signal },
      );
      const state = track(running);
      await flush();
      controller.abort(reason);
      await turns();
      expect(state.settled()).toBe(false);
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
    const controller = new AbortController();
    const running = run(
      pg((signal) => untilAborted(signal)),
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
      const controller = new AbortController();
      const seen = await watchUnhandled(async () => {
        const running = run(
          pg(() => gate.promise),
          {},
          { signal: controller.signal },
        );
        await flush();
        controller.abort(reason);
        await flush();
        gate.reject(late);
        const outcome = await running;
        expect(outcome.kind).toBe('failure');
        if (outcome.kind === 'failure') {
          expect(outcome.error).toBeInstanceOf(QueryFailed);
          expect(Object.is(outcome.error.cause, late)).toBe(true);
          expect(outcome.errors).toEqual([reason]);
        }
        expect(classify.calls).toHaveLength(1);
      });
      expect(seen).toEqual([]);
    }, 0);
  }, 5000);

  it('[B-Effect-coreconc01-61] an already aborted signal never invokes the call', async () => {
    const reason = new Error('R');
    const call = spy(() => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const controller = new AbortController();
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
    const controller = new AbortController();
    const { signal } = controller;
    const pg = airlock({ classify: toQueryFailed });
    expect(abortListenerCount(signal)).toBe(0);
    await run(
      pg(() => Promise.resolve(1)),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(0);
    await run(
      pg(() => Promise.reject(new Error('x'))),
      {},
      { signal },
    );
    expect(abortListenerCount(signal)).toBe(0);
  });

  it('[B-Effect-coreconc01-61] the abort listener is removed after an abort as well', async () => {
    const controller = new AbortController();
    const { signal } = controller;
    const reason = new Error('R');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg((own) => untilAborted(own)),
      {},
      { signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(abortListenerCount(signal)).toBe(0);
  }, 5000);

  it('[B-Effect-coreconc01-61] an abort that is observed before the airlock continues wins over a value already queued', async () => {
    const controller = new AbortController();
    const reason = new Error('R');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(() => Promise.resolve(1)),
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
    const controller = new AbortController();
    const pg = airlock({ classify: classify.fn });
    const running = run(
      pg((signal) => {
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
