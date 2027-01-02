/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { op, run, scope, NamedError } from '@better-effect/core';
import { WIRE_DEFAULTS, wire } from '../src/index.ts';
import type { FactoryContext, WireOptions } from '../src/index.ts';
import { early, flushAll, gate, untilAborted } from './support/async.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';

class RetryConfigInvalid extends NamedError('RetryConfigInvalid')<{
  readonly field: string;
}> {}

function flaky() {
  const counter = { attempts: 0 };
  const failure = new RetryConfigInvalid({ field: 'URL' });
  const parse = op<{ errors: RetryConfigInvalid }>('config')(async (ctx) => {
    counter.attempts += 1;
    if (counter.attempts === 1) return ctx.fail(failure);
    return Promise.resolve({ url: 'https://x' });
  });
  const config = async (_deps: object, { use }: FactoryContext<RetryConfigInvalid>) => use(parse);
  return { counter, failure, config };
}

describe('wire/retry-failed-build', () => {
  it('[DL-61] by default a run after a typed failure builds again', async () => {
    const { counter, config } = flaky();
    const app = wire({ config });
    expect(assertFailure(await run(app))).toBeInstanceOf(RetryConfigInvalid);
    expect(assertOk(await run(app)).config).toStrictEqual({ url: 'https://x' });
    expect(counter.attempts).toBe(2);
  });

  it('[DL-61] [regression] by default a run after a defect builds again', async () => {
    let attempts = 0;
    const app = wire(
      {
        config: async () => {
          attempts += 1;
          if (attempts === 1) return Promise.reject(new Error('boom'));
          return { url: 'https://x' };
        },
      },
      { onBuildFailure: 'retry' },
    );
    expect(defectOf(await run(app))).toStrictEqual(new Error('boom'));
    assertOk(await run(app));
    expect(attempts).toBe(2);
  });

  it('[DL-61][DV-34] with keep a typed failure is kept and re-reported without running a factory', async () => {
    const { counter, failure, config } = flaky();
    const app = wire({ config }, { onBuildFailure: 'keep' });
    expect(assertFailure(await run(app))).toBe(failure);
    expect(assertFailure(await run(app))).toBe(failure);
    expect(counter.attempts).toBe(1);
  });

  it('[DL-61][DV-34] with keep a defect is kept and re-reported', async () => {
    let attempts = 0;
    const boom = new Error('boom');
    const app = wire(
      {
        config: async () => {
          attempts += 1;
          if (attempts === 1) return Promise.reject(boom);
          return { url: 'https://x' };
        },
      },
      { onBuildFailure: 'keep' },
    );
    expect(defectOf(await run(app))).toBe(boom);
    expect(defectOf(await run(app))).toBe(boom);
    expect(attempts).toBe(1);
  });

  it('[DL-61][DV-34] with keep the entries built before the failure are released once and the kept failure releases nothing more', async () => {
    const log: string[] = [];
    const app = wire(
      {
        a: () => acquire(log, 'a'),
        config: async (_deps: { readonly a: unknown }): Promise<number> =>
          Promise.reject(new Error('bad config')),
      },
      { onBuildFailure: 'keep' },
    );
    expect(defectOf(await run(app))).toStrictEqual(new Error('bad config'));
    expect(defectOf(await run(app))).toStrictEqual(new Error('bad config'));
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual(['acquire a', 'release a']);
  });

  it('[DL-61][DV-34] [regression] with keep a disposed wiring reports the disposal, not the kept failure', async () => {
    const { config } = flaky();
    const app = wire({ config }, { onBuildFailure: 'keep' });
    assertFailure(await run(app));
    await app[Symbol.asyncDispose]();
    const reason = reasonOf(await run(app));
    expect(reason).toBeInstanceOf(Error);
    expect(reason).toMatchObject({ name: 'WireDisposedError', message: 'wire: disposed' });
  });

  it('[DL-61][DV-34] [regression] with keep a successful build is still kept as usual', async () => {
    let runs = 0;
    const app = wire(
      {
        a: () => {
          runs += 1;
          return { n: 1 };
        },
      },
      { onBuildFailure: 'keep' },
    );
    const first = assertOk(await run(app));
    const second = assertOk(await run(app));
    expect(second).toBe(first);
    expect(runs).toBe(1);
  });

  it.each(['retry', 'keep'] as const)(
    '[DL-61] [regression] concurrent first runs share one build when onBuildFailure is %s',
    async (onBuildFailure) => {
      const slow = gate();
      const failure = new RetryConfigInvalid({ field: 'URL' });
      let attempts = 0;
      const app = wire(
        {
          config: async (_deps: object, { use }: FactoryContext<RetryConfigInvalid>) =>
            use(
              op<{ errors: RetryConfigInvalid }>('config')(async (ctx) => {
                attempts += 1;
                await slow.promise;
                return ctx.fail(failure);
              }),
            ),
        },
        { onBuildFailure },
      );
      const one = early(run(app));
      const two = early(run(app));
      await flushAll();
      slow.resolve();
      expect(assertFailure(await one)).toBe(failure);
      expect(assertFailure(await two)).toBe(failure);
      expect(attempts).toBe(1);
    },
  );

  it('[DL-61][DV-34] [regression] an abandoned build is never kept, even with keep', async () => {
    let attempts = 0;
    const app = wire(
      {
        config: async (_deps: object, { signal }: { readonly signal: AbortSignal }) => {
          attempts += 1;
          if (attempts === 1) await untilAborted(signal);
          return { url: 'https://x' };
        },
      },
      { onBuildFailure: 'keep' },
    );
    const abandoned = await run(
      scope(
        async (children) => {
          const task = children.spawn(app);
          await flushAll();
          task.abort(new Error('caller gave up'));
          return task.done;
        },
        { onExit: 'abort' },
      ),
    );
    expect(reasonOf(assertOk(abandoned))).toStrictEqual(new Error('caller gave up'));
    expect(assertOk(await run(app)).config).toStrictEqual({ url: 'https://x' });
    expect(attempts).toBe(2);
  });

  it('[DL-61][DV-34] the defaults are named', async () => {
    expect(Reflect.get(WIRE_DEFAULTS, 'onBuildFailure')).toBe('retry');
    const { counter, config } = flaky();
    const app = wire({ config }, {});
    assertFailure(await run(app));
    assertOk(await run(app));
    expect(counter.attempts).toBe(2);
  });

  it('[DL-61] [regression] the option type is the two strings only', () => {
    const accepted = [
      { onBuildFailure: 'retry' },
      { onBuildFailure: 'keep' },
    ] satisfies WireOptions[];
    // @ts-expect-error -- onBuildFailure takes retry or keep
    const refusedString: WireOptions = { onBuildFailure: 'no' };
    // @ts-expect-error -- onBuildFailure takes retry or keep
    const refusedBoolean: WireOptions = { onBuildFailure: false };
    expect(accepted).toHaveLength(2);
    expect(refusedString).toBeDefined();
    expect(refusedBoolean).toBeDefined();
  });
});
