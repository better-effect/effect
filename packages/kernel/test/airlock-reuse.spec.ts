import { describe, expect, it } from '@rstest/core';
import { airlock } from '../src/airlock.ts';
import type { Airlock } from '../src/airlock.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
import type { Op } from '../src/types.ts';
import { abortController } from './support/abort-controller.ts';
import { deferred } from './support/deferred.ts';
import { expectType, typeOnly } from './support/expect-type.ts';
import { flush } from './support/ops.ts';

class ConnectionLost extends NamedError('ConnectionLost')<{ cause: unknown }> {}
class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
class AwsCallFailed extends NamedError('AwsCallFailed')<{ cause: unknown }> {}
class Unrelated extends NamedError('Unrelated')<{ cause: unknown }> {}
type PgError = ConnectionLost | QueryFailed;

const toQueryFailed = (thrown: unknown): QueryFailed => new QueryFailed({ cause: thrown });

async function rejecting(reason: unknown): Promise<never> {
  const pending = deferred<never>();
  pending.reject(reason);
  return pending.promise;
}

describe('core/airlock', () => {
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
    expect(await run(build(), {}, { signal: controller.signal })).toStrictEqual({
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
    const fakeHTTP = {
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
          const req = fakeHTTP.request({ signal });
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
    expect(first).toStrictEqual({ kind: 'ok', value: { a: 1 } });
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
