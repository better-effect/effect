import { describe, expect, it } from '@rstest/core';
import { panic, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { early, flushAll, gate } from './support/async.ts';
import { failingRelease } from './support/resources.ts';

const reasons: readonly (readonly [string, unknown])[] = [
  ['an error', new Error('left')],
  ['NaN', Number.NaN],
];

describe.each(reasons)('abort order probe with %s', (_name, reason) => {
  it.each([1, 2])('reports no abort reason with %i waiters', async (waiters) => {
    const buildError = new Error('build failed');
    const lateError = new Error('late');
    const caller = new AbortController();
    const reported: unknown[] = [];
    const brokenGate = gate();
    const lateGate = gate();
    const cleanupGate = gate();
    const app = wire(
      {
        held: () => ({
          [Symbol.asyncDispose]: async () => {
            await cleanupGate.promise;
          },
        }),
        broken: async () => {
          await brokenGate.promise;
          return panic(buildError);
        },
        late: async () => {
          await lateGate.promise;
          return failingRelease([], 'late', lateError);
        },
        echo: (_deps: object, context: FactoryContext<unknown>) =>
          new Promise<never>((resolve) => {
            caller.signal.addEventListener(
              'abort',
              () => {
                resolve((async () => context.fail(caller.signal.reason))());
              },
              { once: true },
            );
          }),
      },
      {
        onError: (error) => {
          reported.push(error);
          if (error === lateError) caller.abort(reason);
        },
      },
    );
    const leaving = early(run(app, {}, { signal: caller.signal }));
    const staying = waiters === 2 ? early(run(app, {})) : undefined;
    await flushAll();
    brokenGate.resolve();
    await flushAll();
    lateGate.resolve();
    await flushAll();
    cleanupGate.resolve();
    await leaving;
    await staying;
    await flushAll();
    expect(reported).toStrictEqual(waiters === 1 ? [lateError, buildError] : [lateError]);
  });
});
