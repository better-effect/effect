import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { flush, flushAll, spy, throwNow, untilAborted } from './support/ops.ts';
import { thenableOf } from './support/thenable.ts';
import { collectUnhandled, settledProbe } from './support/unhandled.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class AwsCallFailed extends NamedError('AwsCallFailed')<{ cause: unknown }> {}
class Unrelated extends NamedError('Unrelated')<{ cause: unknown }> {}
type PgError = ConnectionLost | QueryFailed;

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

const TURNS = 10;

async function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

async function withGate<T>(body: (gate: ReturnType<typeof deferred<T>>) => Promise<void>, open: T) {
  const gate = deferred<T>();
  try {
    await body(gate);
  } finally {
    gate.resolve(open);
  }
}

const RETURNED_VALUES = [
  { returned: 'the number 7', value: 7, make: (): unknown => 7 },
  {
    returned: 'the undefined value',
    value: undefined,
    make: (): unknown => undefined,
  },
  {
    returned: 'a hand-made object with only a then method resolving 8',
    value: 8,
    make: (): unknown => thenableOf(8),
  },
];

const REJECTION_VALUES = [
  { label: 'the string "text"', thrown: 'text' },
  { label: 'undefined', thrown: undefined },
  { label: 'null', thrown: null },
  { label: '0', thrown: 0 },
  {
    label: 'a NamedError error instance',
    thrown: new QueryFailed({ cause: 'x' }),
  },
  { label: 'a plain object { code: 1 }', thrown: { code: 1 } },
];

describe('core/airlock', () => {
  it('[B-Effect-coreconc01-12] a resolved call ends ok with the value and classify is not called', async () => {
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    expect(await run(pg(async () => Promise.resolve(5)))).toEqual({
      kind: 'ok',
      value: 5,
    });
    expect(classify.calls).toHaveLength(0);
  });

  for (const row of RETURNED_VALUES) {
    it(`[B-Effect-coreconc01-12] the call may return a plain value or a thenable: ${row.returned}`, async () => {
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      expect(await run(pg(row.make))).toEqual({ kind: 'ok', value: row.value });
      expect(classify.calls).toHaveLength(0);
    });
  }

  it('[B-Effect-coreconc01-12] a rejection goes through classify and the op fails with exactly what classify returned', async () => {
    const reset = new Error('connection reset');
    const queryFailed = new QueryFailed({ cause: reset });
    const classify = spy((thrown: unknown) =>
      thrown === reset ? queryFailed : toQueryFailed(thrown),
    );
    const pg = airlock({ classify: classify.fn });
    const outcome = await run(pg(async () => Promise.reject(reset)));
    expect(outcome).toEqual({ kind: 'failure', error: queryFailed });
    expect(outcome.kind === 'failure' && outcome.error === queryFailed).toBe(true);
    expect(Object.is(queryFailed.cause, reset)).toBe(true);
    expect(classify.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-12] a synchronous throw inside the call is classified the same way', async () => {
    const syncError = new Error('sync');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(pg(() => throwNow(syncError)));
    const outcome = await running;
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, syncError)).toBe(true);
    }
  });

  for (const row of REJECTION_VALUES) {
    it(`[B-Effect-coreconc01-12] any rejection value is handed to classify unchanged: ${row.label}`, async () => {
      const pg = airlock<unknown>({ classify: (value) => value });
      const outcome = await run(pg(async () => rejecting(row.thrown)));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, row.thrown)).toBe(true);
    });
  }

  it('[B-Effect-coreconc01-12] the call and classify are each called with exactly one argument and no this', async () => {
    const seen: { who: string; count: number; self: unknown }[] = [];
    async function call(this: unknown, ...args: unknown[]): Promise<number> {
      seen.push({ who: 'call', count: args.length, self: this });
      return seen.filter((entry) => entry.who === 'call').length === 1
        ? Promise.resolve(1)
        : Promise.reject(new Error('second'));
    }
    function classify(this: unknown, ...args: unknown[]): QueryFailed {
      seen.push({ who: 'classify', count: args.length, self: this });
      return toQueryFailed(args[0]);
    }
    const pg = airlock({ classify });
    await run(pg(call));
    await run(pg(call));
    expect(seen.filter((entry) => entry.who === 'call')).toEqual([
      { who: 'call', count: 1, self: undefined },
      { who: 'call', count: 1, self: undefined },
    ]);
    expect(seen.filter((entry) => entry.who === 'classify')).toEqual([
      { who: 'classify', count: 1, self: undefined },
    ]);
  });

  it('[new] the failure of an airlocked call fails the enclosing op through use', async () => {
    const boom = new Error('boom');
    const log: string[] = [];
    const pg = airlock({ classify: toQueryFailed });
    const main = op<{ errors: QueryFailed }>('main')(async (ctx) => {
      await ctx.use(pg(async () => Promise.reject(boom)));
      log.push('after use');
      return 1;
    });
    const outcome = await run(main);
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, boom)).toBe(true);
    }
    expect(log).toEqual([]);
  });

  it('[new] a classify that throws ends the op as a defect with the thrown value', async () => {
    const thrownObject = { code: 1 };
    const pg = airlock<QueryFailed>({
      classify: () => throwNow(thrownObject),
    });
    const outcome = await run(pg(async () => Promise.reject(new Error('c'))));
    expect(outcome).toEqual({ kind: 'defect', defect: thrownObject });
    expect(outcome.kind === 'defect' && outcome.defect === thrownObject).toBe(true);
  });

  it('[new] a classify that throws for a synchronous throw of the call is a defect too', async () => {
    const classifierBroke = new Error('classifier broke');
    const pg = airlock<QueryFailed>({
      classify: () => throwNow(classifierBroke),
    });
    const outcome = await run(pg(() => throwNow(new Error('c'))));
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect === classifierBroke).toBe(true);
  });

  it('[new] building the op calls nothing', () => {
    const call = spy(async () => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    const built = pg(call.fn);
    expect(typeof built).toBe('function');
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[new] running the same op twice calls the call twice', async () => {
    const call = spy(async () => Promise.resolve(1));
    const target = airlock({ classify: toQueryFailed })(call.fn);
    const first = await run(target);
    const second = await run(target);
    expect(call.calls).toHaveLength(2);
    expect(first.kind).toBe('ok');
    expect(second.kind).toBe('ok');
  });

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

  it('[new] an airlock is reusable and classifies each call independently', async () => {
    const pg = airlock<PgError>({
      classify: (thrown) =>
        thrown === 'reset'
          ? new ConnectionLost({ cause: thrown })
          : new QueryFailed({ cause: thrown }),
    });
    const first = await run(pg(async () => rejecting('reset')));
    const second = await run(pg(async () => Promise.reject(new Error('syntax'))));
    expect(first.kind === 'failure' && first.error instanceof ConnectionLost).toBe(true);
    expect(second.kind === 'failure' && second.error instanceof QueryFailed).toBe(true);
  });

  it('[new] an inline airlock covers a one-off call (the migration target of Effect.tryPromise)', async () => {
    const received: { abortSignal: AbortSignal }[] = [];
    let failNext = false;
    const sdk = {
      async send(_cmd: string, options: { abortSignal: AbortSignal }): Promise<string> {
        received.push(options);
        return failNext ? Promise.reject(new Error('denied')) : Promise.resolve('sent');
      },
    };
    const controller = abortController();
    const build = () =>
      airlock({
        classify: (thrown: unknown) => new AwsCallFailed({ cause: thrown }),
      })(async (signal) => sdk.send('cmd', { abortSignal: signal }));
    expect(await run(build(), {}, { signal: controller.signal })).toEqual({
      kind: 'ok',
      value: 'sent',
    });
    expect(received[0]?.abortSignal === controller.signal).toBe(true);
    failNext = true;
    const outcome = await run(build(), {}, { signal: controller.signal });
    expect(outcome.kind === 'failure' && outcome.error instanceof AwsCallFailed).toBe(true);
  });

  it('[new] a callback-style library is wrapped by a promise that wires the signal', async () => {
    type Handler = (error: unknown) => void;
    const requests: { readonly fail: (error: Error) => void }[] = [];
    const fakeHttp = {
      request(options: { signal: AbortSignal }) {
        let onError: Handler = () => {};
        options.signal.addEventListener(
          'abort',
          () => {
            onError(options.signal.reason);
          },
          { once: true },
        );
        requests.push({
          fail: (error) => {
            onError(error);
          },
        });
        return {
          on(_event: 'error', handler: Handler): void {
            onError = handler;
          },
        };
      },
    };
    const pg = airlock({ classify: toQueryFailed });
    const wrap = pg(
      async (signal) =>
        new Promise<string>((_resolve, reject) => {
          const req = fakeHttp.request({ signal });
          req.on('error', reject);
        }),
    );
    const controller = abortController();
    const running = run(wrap, {}, { signal: controller.signal });
    await flush();
    controller.abort();
    const aborted = await running;
    expect(aborted.kind).toBe('aborted');
    expect(aborted.kind === 'aborted' && aborted.reason === controller.signal.reason).toBe(true);
    const second = run(wrap);
    await flush();
    const broken = new Error('socket hang up');
    requests[1]?.fail(broken);
    const outcome = await second;
    expect(outcome.kind).toBe('failure');
    expect(outcome.kind === 'failure' && Object.is(outcome.error.cause, broken)).toBe(true);
  }, 5000);

  it('[new] the call may be synchronous code such as reading a file with a sync API', async () => {
    const pg = airlock({ classify: toQueryFailed });
    const first = await run(pg((): unknown => JSON.parse('{"a":1}')));
    const second = await run(pg((): unknown => JSON.parse('{')));
    expect(first).toEqual({ kind: 'ok', value: { a: 1 } });
    expect(second.kind).toBe('failure');
    expect(second.kind === 'failure' && second.error.cause instanceof SyntaxError).toBe(true);
  });

  it('[new] an explicit exported union is checked against classify by assignment', () => {
    const pg: Airlock<PgError> = airlock({ classify: toQueryFailed });
    const wide: Airlock<PgError> = airlock<PgError>({
      classify: (thrown) =>
        thrown === 'x' ? new ConnectionLost({ cause: thrown }) : toQueryFailed(thrown),
    });
    typeOnly(() => {
      // @ts-expect-error -- a class outside PgError is not assignable
      const bad: Airlock<PgError> = airlock({
        classify: (thrown: unknown) => new Unrelated({ cause: thrown }),
      });
      expectType<Airlock<PgError>>()(bad);
      expectType<Op<number, PgError>>()(pg(() => 1));
    });
    expect(typeof wide).toBe('function');
  });

  it('[new] classify is required and must be a function', () => {
    typeOnly(() => [
      // @ts-expect-error -- classify is required
      airlock(),
      // @ts-expect-error -- classify is required
      airlock({}),
      // @ts-expect-error -- classify must be a function
      airlock({ classify: 'x' }),
    ]);
    expect(typeof airlock({ classify: toQueryFailed })).toBe('function');
  });

  it('[new] the call must take at most the signal and return a value or a promise', () => {
    const pg = airlock({ classify: toQueryFailed });
    typeOnly(() => [
      pg(async (signal) => Promise.resolve(signal.aborted)),
      pg(() => 1),
      // @ts-expect-error -- a required second parameter is not allowed
      pg((signal: AbortSignal, extra: number) => signal.aborted && extra > 0),
      // @ts-expect-error -- the call must be a function
      pg(42),
    ]);
    expect(typeof pg).toBe('function');
  });
});
