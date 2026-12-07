/* eslint-disable @typescript-eslint/prefer-promise-reject-errors, @typescript-eslint/only-throw-error, @typescript-eslint/unbound-method, @typescript-eslint/no-unused-vars -- rejections and throws carry arbitrary values on purpose; unused parameters pin call shapes */
import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { op } from '../src/op.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import { deferred } from './support/deferred.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { abortListenerCount } from './support/listeners.ts';
import { flush, keysOf, spy, untilAborted } from './support/ops.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class AwsCallFailed extends NamedError('AwsCallFailed')<{ cause: unknown }> {}
class Unrelated extends NamedError('Unrelated')<{ cause: unknown }> {}
type PgError = ConnectionLost | QueryFailed;

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

const TURNS = 10;
async function turns(): Promise<void> {
  for (let i = 0; i < TURNS; i += 1) {
    await flush();
  }
}

/** Tracks whether a promise has settled, without awaiting it. */
function track(promise: Promise<unknown>): { readonly settled: () => boolean } {
  let done = false;
  const finish = (): void => {
    done = true;
  };
  promise.then(finish, finish);
  return { settled: () => done };
}

/** Runs the body while recording every unhandled rejection of the process. */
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

/** Hands the body a gate that is opened in a finally block, so a failing assertion never leaves a call hanging. */
async function withGate<T>(body: (gate: ReturnType<typeof deferred<T>>) => Promise<void>, open: T) {
  const gate = deferred<T>();
  try {
    await body(gate);
  } finally {
    gate.resolve(open);
  }
}

describe('core/airlock', () => {
  // ------------------------------------------------------------ valid: the three endings of a call

  it('[B-Effect-coreconc01-12] a resolved call ends ok with the value and classify is not called', async () => {
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    expect(await run(pg(() => Promise.resolve(5)))).toEqual({
      kind: 'ok',
      value: 5,
    });
    expect(classify.calls).toHaveLength(0);
  });

  it.each([
    { returned: 'the number 7', value: 7, make: (): unknown => 7 },
    {
      returned: 'the undefined value',
      value: undefined,
      make: (): unknown => undefined,
    },
    {
      returned: 'a hand-made object with only a then method resolving 8',
      value: 8,
      make: (): unknown => ({
        // oxlint-disable-next-line unicorn/no-thenable -- the scenario needs a hand-made thenable
        then(onFulfilled: (value: number) => void): void {
          onFulfilled(8);
        },
      }),
    },
  ])(
    '[B-Effect-coreconc01-12] the call may return a plain value or a thenable: $returned',
    async ({ value, make }) => {
      const classify = spy(toQueryFailed);
      const pg = airlock({ classify: classify.fn });
      expect(await run(pg(make))).toEqual({ kind: 'ok', value });
      expect(classify.calls).toHaveLength(0);
    },
  );

  it('[B-Effect-coreconc01-12] a rejection goes through classify and the op fails with exactly what classify returned', async () => {
    const c = new Error('connection reset');
    const q = new QueryFailed({ cause: c });
    const classify = spy((thrown: unknown) => (thrown === c ? q : toQueryFailed(thrown)));
    const pg = airlock({ classify: classify.fn });
    const outcome = await run(pg(() => Promise.reject(c)));
    expect(outcome).toEqual({ kind: 'failure', error: q });
    expect(outcome.kind === 'failure' && outcome.error === q).toBe(true);
    expect(Object.is(q.cause, c)).toBe(true);
    expect(classify.calls).toHaveLength(1);
  });

  it('[B-Effect-coreconc01-12] a synchronous throw inside the call is classified the same way', async () => {
    const c = new Error('sync');
    const pg = airlock({ classify: toQueryFailed });
    const running = run(
      pg(() => {
        throw c;
      }),
    );
    const outcome = await running;
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, c)).toBe(true);
    }
  });

  it.each([
    { label: 'the string "text"', thrown: 'text' },
    { label: 'undefined', thrown: undefined },
    { label: 'null', thrown: null },
    { label: '0', thrown: 0 },
    {
      label: 'a NamedError error instance',
      thrown: new QueryFailed({ cause: 'x' }),
    },
    { label: 'a plain object { code: 1 }', thrown: { code: 1 } },
  ])(
    '[B-Effect-coreconc01-12] any rejection value is handed to classify unchanged: $label',
    async ({ thrown }) => {
      const pg = airlock<unknown>({ classify: (value) => value });
      const outcome = await run(pg(() => Promise.reject(thrown)));
      expect(outcome.kind).toBe('failure');
      expect(outcome.kind === 'failure' && Object.is(outcome.error, thrown)).toBe(true);
    },
  );

  it('[B-Effect-coreconc01-12] the call and classify are each called with exactly one argument and no this', async () => {
    const seen: { who: string; count: number; self: unknown }[] = [];
    function call(this: unknown, ...args: unknown[]): Promise<number> {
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
    const c = new Error('boom');
    const log: string[] = [];
    const pg = airlock({ classify: toQueryFailed });
    const main = op<{ errors: QueryFailed }>('main')(async ({ use }) => {
      await use(pg(() => Promise.reject(c)));
      log.push('after use');
      return 1;
    });
    const outcome = await run(main);
    expect(outcome.kind).toBe('failure');
    if (outcome.kind === 'failure') {
      expect(outcome.error).toBeInstanceOf(QueryFailed);
      expect(Object.is(outcome.error.cause, c)).toBe(true);
    }
    expect(log).toEqual([]);
  });

  // ------------------------------------------------------------ invalid and exceptional: classify itself

  it('[new] a classify that throws ends the op as a defect with the thrown value', async () => {
    const m = { code: 1 };
    const pg = airlock<QueryFailed>({
      classify: () => {
        throw m;
      },
    });
    const outcome = await run(pg(() => Promise.reject(new Error('c'))));
    expect(outcome).toEqual({ kind: 'defect', defect: m });
    expect(outcome.kind === 'defect' && outcome.defect === m).toBe(true);
  });

  it('[new] a classify that throws for a synchronous throw of the call is a defect too', async () => {
    const k = new Error('classifier broke');
    const pg = airlock<QueryFailed>({
      classify: () => {
        throw k;
      },
    });
    const outcome = await run(
      pg(() => {
        throw new Error('c');
      }),
    );
    expect(outcome.kind).toBe('defect');
    expect(outcome.kind === 'defect' && outcome.defect === k).toBe(true);
  });

  it('[new] building the op calls nothing', () => {
    const call = spy(() => Promise.resolve(1));
    const classify = spy(toQueryFailed);
    const pg = airlock({ classify: classify.fn });
    pg(call.fn);
    expect(call.calls).toHaveLength(0);
    expect(classify.calls).toHaveLength(0);
  });

  it('[new] running the same op twice calls the call twice', async () => {
    const call = spy(() => Promise.resolve(1));
    const target = airlock({ classify: toQueryFailed })(call.fn);
    const first = await run(target);
    const second = await run(target);
    expect(call.calls).toHaveLength(2);
    expect(first.kind).toBe('ok');
    expect(second.kind).toBe('ok');
  });

  // ------------------------------------------------------------ the run's own signal

  it("[B-Effect-coreconc01-13] the call receives the run's own signal", async () => {
    const controller = new AbortController();
    const pg = airlock({ classify: toQueryFailed });
    const outcome = await run(
      pg(({ signal }) => Promise.resolve(signal)),
      {},
      { signal: controller.signal },
    );
    expect(outcome.kind === 'ok' && outcome.value === controller.signal).toBe(true);
  });

  it('[AS-01] the call receives one object that holds the signal and nothing else', async () => {
    const controller = new AbortController();
    const pg = airlock({ classify: toQueryFailed });
    const outcome = await run(
      pg((context) => Promise.resolve(context)),
      {},
      { signal: controller.signal },
    );
    expect(outcome.kind === 'ok' ? keysOf(outcome.value) : []).toEqual(['signal']);
    expect(
      outcome.kind === 'ok' && Reflect.get(outcome.value, 'signal') === controller.signal,
    ).toBe(true);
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
        pg(({ signal }) => {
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

  // ------------------------------------------------------------ cooperative abort (Q-RP-07)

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
      pg(({ signal }) => untilAborted(signal)),
      {},
      { signal: controller.signal },
    );
    await flush();
    controller.abort(reason);
    expect(await running).toEqual({ kind: 'aborted', reason });
    expect(classify.calls).toHaveLength(0);
  }, 5000);

  // Orchestrator ruling 1 (findings.md, phase3 BDD rulings): a non-abort rejection after the abort is classified,
  // the typed failure wins and the abort reason is kept as errors.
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
      pg(({ signal: own }) => untilAborted(own)),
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
      pg(({ signal }) => {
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

  // ------------------------------------------------------------ the module shape (CC-17)

  it('[new] an airlock is reusable and classifies each call independently', async () => {
    const pg = airlock<PgError>({
      classify: (thrown) =>
        thrown === 'reset'
          ? new ConnectionLost({ cause: thrown })
          : new QueryFailed({ cause: thrown }),
    });
    const first = await run(pg(() => Promise.reject('reset')));
    const second = await run(pg(() => Promise.reject(new Error('syntax'))));
    expect(first.kind === 'failure' && first.error instanceof ConnectionLost).toBe(true);
    expect(second.kind === 'failure' && second.error instanceof QueryFailed).toBe(true);
  });

  it('[new] an inline airlock covers a one-off call (the migration target of Effect.tryPromise)', async () => {
    const received: { abortSignal: AbortSignal }[] = [];
    let failNext = false;
    const sdk = {
      send(_cmd: string, options: { abortSignal: AbortSignal }): Promise<string> {
        received.push(options);
        return failNext ? Promise.reject(new Error('denied')) : Promise.resolve('sent');
      },
    };
    const controller = new AbortController();
    const build = () =>
      airlock({
        classify: (thrown: unknown) => new AwsCallFailed({ cause: thrown }),
      })(({ signal }) => sdk.send('cmd', { abortSignal: signal }));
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
    type Handler = (error: Error) => void;
    const requests: { readonly fail: (error: Error) => void }[] = [];
    const fakeHttp = {
      request(options: { signal: AbortSignal }, _done: (body: string) => void) {
        let onError: Handler = () => {};
        options.signal.addEventListener(
          'abort',
          () => {
            onError(options.signal.reason as Error);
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
      ({ signal }) =>
        new Promise<string>((resolve, reject) => {
          const req = fakeHttp.request({ signal }, resolve);
          req.on('error', reject);
        }),
    );
    const controller = new AbortController();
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
    const first = await run(pg(() => JSON.parse('{"a":1}') as unknown));
    const second = await run(pg(() => JSON.parse('{') as unknown));
    expect(first).toEqual({ kind: 'ok', value: { a: 1 } });
    expect(second.kind).toBe('failure');
    expect(second.kind === 'failure' && second.error.cause instanceof SyntaxError).toBe(true);
  });

  // ------------------------------------------------------------ type level

  it('[new] an explicit exported union is checked against classify by assignment', () => {
    const pg: Airlock<PgError> = airlock({ classify: toQueryFailed });
    const wide: Airlock<PgError> = airlock<PgError>({
      classify: (thrown) =>
        thrown === 'x' ? new ConnectionLost({ cause: thrown }) : toQueryFailed(thrown),
    });
    typeOnly(() => {
      // @ts-expect-error a class outside PgError is not assignable
      const bad: Airlock<PgError> = airlock({
        classify: (thrown: unknown) => new Unrelated({ cause: thrown }),
      });
      expectType<Airlock<PgError>>()(bad);
      expectType<Op<number, PgError>>()(pg(() => 1));
    });
    expect(typeof wide).toBe('function');
  });

  it('[new] classify is required and must be a function', () => {
    typeOnly(() => {
      // @ts-expect-error classify is required
      airlock();
      // @ts-expect-error classify is required
      airlock({});
      // @ts-expect-error classify must be a function
      airlock({ classify: 'x' });
    });
    expect(typeof airlock({ classify: toQueryFailed })).toBe('function');
  });

  it('[new] the call must take at most the signal and return a value or a promise', () => {
    const pg = airlock({ classify: toQueryFailed });
    typeOnly(() => {
      pg(({ signal }) => Promise.resolve(signal.aborted));
      pg(() => 1);
      // @ts-expect-error a required second parameter is not allowed
      pg((_signal, _extra: number) => 1);
      // @ts-expect-error the call must be a function
      pg(42);
    });
    expect(typeof pg).toBe('function');
  });
});
