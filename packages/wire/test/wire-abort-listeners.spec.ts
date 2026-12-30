import { afterEach, describe, expect, it, rs } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import { abortListenerCount } from '../../kernel/test/support/listeners.ts';
import { early, flushAll, gate, watch } from './support/async.ts';
import { reasonOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';

function observeLinks() {
  const links = rs.spyOn(AbortSignal, 'any');
  return (parent: AbortSignal): number => {
    let count = abortListenerCount(parent);
    for (const [index, [signals]] of links.mock.calls.entries()) {
      const result = links.mock.results[index];
      if (signals.length === 1 && signals[0] === parent && result?.type === 'return') {
        count += abortListenerCount(result.value);
      }
    }
    return count;
  };
}

afterEach(() => {
  rs.restoreAllMocks();
});

function gatedWiring(onStart: () => void = () => undefined) {
  const buildGate = gate();
  const signals: AbortSignal[] = [];
  const reported: unknown[] = [];
  const app = wire(
    {
      value: async (_deps: object, context: FactoryContext) => {
        signals.push(context.signal);
        onStart();
        await buildGate.promise;
        return 'value';
      },
    },
    {
      onError: (error) => {
        reported.push(error);
      },
    },
  );
  return { app, buildGate, signals, reported };
}

describe('wire/abort listeners', () => {
  it.each(['ok', 'defect'] as const)(
    '[WAL-01] unlinks the build from the wiring signal when it ends in %s',
    async (kind) => {
      const listenerCount = observeLinks();
      const controller = abortController();
      const buildGate = gate();
      const app = wire(
        {
          value: async () => {
            await buildGate.promise;
            return kind === 'ok' ? 'value' : panic(new Error('build failed'));
          },
        },
        { signal: controller.signal },
      );
      const pending = early(run(app));
      await flushAll();
      const during = listenerCount(controller.signal);
      const direct = abortListenerCount(controller.signal);
      buildGate.resolve();
      expect((await pending).kind).toBe(kind);
      expect(during).toBe(1);
      expect(direct).toBe(0);
      expect(listenerCount(controller.signal)).toBe(0);
    },
  );

  it('[WAL-02] unlinks the build from the wiring signal when the last caller leaves', async () => {
    const listenerCount = observeLinks();
    const shutdown = abortController();
    const caller = abortController();
    const buildGate = gate();
    const app = wire({ value: async () => buildGate.promise }, { signal: shutdown.signal });
    const pending = early(run(app, {}, { signal: caller.signal }));
    await flushAll();
    expect(listenerCount(shutdown.signal)).toBe(1);
    expect(abortListenerCount(shutdown.signal)).toBe(0);
    const abortReason = new Error('caller left');
    caller.abort(abortReason);
    expect(reasonOf(await pending)).toBe(abortReason);
    expect(listenerCount(shutdown.signal)).toBe(0);
    buildGate.resolve();
    await flushAll();
  });

  it('[WAL-03] [regression] a caller that leaves ends only its own wait and leaves no listener', async () => {
    const listenerCount = observeLinks();
    const first = abortController();
    const second = abortController();
    const at = gatedWiring();
    const leaving = early(run(at.app, {}, { signal: first.signal }));
    const waiting = early(run(at.app, {}, { signal: second.signal }));
    await flushAll();
    expect(listenerCount(first.signal)).toBe(1);
    expect(listenerCount(second.signal)).toBe(1);
    const abortReason = new Error('first caller left');
    first.abort(abortReason);
    expect(reasonOf(await leaving)).toBe(abortReason);
    expect(at.signals.map((signal) => signal.aborted)).toStrictEqual([false]);
    at.buildGate.resolve();
    expect(assertOk(await waiting)).toStrictEqual({ value: 'value' });
    expect(listenerCount(first.signal)).toBe(0);
    expect(listenerCount(second.signal)).toBe(0);
  });

  it.each([
    ['an error', new Error('caller left')],
    ['NaN', Number.NaN],
  ] as const)(
    '[WAL-04] a caller whose signal aborts with %s while the factories start leaves at once',
    async (_name, abortReason) => {
      const caller = abortController();
      const at = gatedWiring(() => {
        caller.abort(abortReason);
      });
      const pending = early(run(at.app, {}, { signal: caller.signal }));
      const left = watch(pending);
      await flushAll();
      const leftBeforeTheGate = left.isDone();
      const abortedBeforeTheGate = at.signals.map((signal) => signal.aborted);
      at.buildGate.resolve();
      const outcome = await pending;
      expect(leftBeforeTheGate).toBe(true);
      expect(abortedBeforeTheGate).toStrictEqual([true]);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe(abortReason);
      await flushAll();
      expect(at.reported).toStrictEqual([]);
    },
  );

  it('[WAL-05] [regression] an aborted signal of the wiring ends the build with its reason and gets no listener', async () => {
    const shutdown = abortController();
    const listenerCount = observeLinks();
    const abortReason = new Error('shutdown');
    shutdown.abort(abortReason);
    const app = wire({ value: () => 'value' }, { signal: shutdown.signal });
    expect(reasonOf(await run(app))).toBe(abortReason);
    expect(listenerCount(shutdown.signal)).toBe(0);
  });

  it('[WAL-06] a caller that leaves with NaN while the factories start does not end the build of another caller', async () => {
    const first = abortController();
    const at = gatedWiring(() => {
      first.abort(Number.NaN);
    });
    const leaving = early(run(at.app, {}, { signal: first.signal }));
    const waiting = early(run(at.app));
    const left = watch(leaving);
    await flushAll();
    const leftBeforeTheGate = left.isDone();
    const abortedBeforeTheGate = at.signals.map((signal) => signal.aborted);
    at.buildGate.resolve();
    const outcomes = await Promise.all([leaving, waiting]);
    expect(leftBeforeTheGate).toBe(true);
    expect(abortedBeforeTheGate).toStrictEqual([false]);
    expect(outcomes[0].kind).toBe('aborted');
    expect(reasonOf(outcomes[0])).toBe(Number.NaN);
    expect(assertOk(outcomes[1])).toStrictEqual({ value: 'value' });
    expect(at.reported).toStrictEqual([]);
  });

  it.each(['alone', 'shared'] as const)(
    '[WAL-07] a caller whose signal aborts with NaN during a wait that is %s ends aborted',
    async (kind) => {
      const caller = abortController();
      const at = gatedWiring();
      const pending = early(run(at.app, {}, { signal: caller.signal }));
      const others = kind === 'shared' ? [early(run(at.app))] : [];
      const left = watch(pending);
      await flushAll();
      caller.abort(Number.NaN);
      await flushAll();
      const leftBeforeTheGate = left.isDone();
      const abortedBeforeTheGate = at.signals.map((signal) => signal.aborted);
      at.buildGate.resolve();
      const outcome = await pending;
      const received = await Promise.all(others);
      expect(leftBeforeTheGate).toBe(true);
      expect(abortedBeforeTheGate).toStrictEqual([kind === 'alone']);
      expect(outcome.kind).toBe('aborted');
      expect(reasonOf(outcome)).toBe(Number.NaN);
      expect(received.map((other) => assertOk(other))).toStrictEqual(
        others.map(() => ({ value: 'value' })),
      );
      expect(at.reported).toStrictEqual([]);
    },
  );

  it('[WAL-08] a run whose signal is already aborted with NaN ends aborted and starts no factory', async () => {
    const caller = abortController();
    caller.abort(Number.NaN);
    const at = gatedWiring();
    const outcome = await run(at.app, {}, { signal: caller.signal });
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(Number.NaN);
    expect(at.signals).toStrictEqual([]);
    expect(at.reported).toStrictEqual([]);
  });

  it('[WAL-09] a run ends with the reason that was read when its signal aborted', async () => {
    const caller = abortController();
    const reads: object[] = [];
    Object.defineProperty(caller.signal, 'reason', {
      get: () => {
        const next = { read: reads.length };
        reads.push(next);
        return next;
      },
    });
    const at = gatedWiring();
    const pending = early(run(at.app, {}, { signal: caller.signal }));
    await flushAll();
    caller.abort();
    const outcome = await pending;
    at.buildGate.resolve();
    expect(outcome.kind).toBe('aborted');
    expect(reasonOf(outcome)).toBe(reads[0]);
    await flushAll();
    expect(at.reported).toStrictEqual([]);
  });
});
