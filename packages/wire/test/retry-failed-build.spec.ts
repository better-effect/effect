/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { op, run, scope, NamedError } from '@better-effect/core';
import { WIRE_DEFAULTS, wire } from '../src/index.ts';
import type { FactoryContext, WireOptions } from '../src/index.ts';
import { early, flushAll, gate, untilAborted } from './support/async.ts';
import { defectOf, failureOf, reasonOf, valueOf } from './support/outcomes.ts';
import { acquire } from './support/resources.ts';

class RetryConfigInvalid extends NamedError('RetryConfigInvalid')<{
  readonly field: string;
}> {}

function flaky() {
  const counter = { attempts: 0 };
  const failure = new RetryConfigInvalid({ field: 'URL' });
  const parse = op<{ errors: RetryConfigInvalid }>('config')((ctx) => {
    counter.attempts += 1;
    if (counter.attempts === 1) return ctx.fail(failure);
    return Promise.resolve({ url: 'https://x' });
  });
  const config = (_deps: object, { use }: FactoryContext<RetryConfigInvalid>) => use(parse);
  return { counter, failure, config };
}

describe('wire/retry-failed-build', () => {
  it('[DL-61] by default a run after a typed failure builds again', async () => {
    const { counter, config } = flaky();
    const app = wire({ config });
    expect(failureOf(await run(app.deps))).toBeInstanceOf(RetryConfigInvalid);
    expect(valueOf(await run(app.deps)).config).toStrictEqual({ url: 'https://x' });
    expect(counter.attempts).toBe(2);
  });

  it('[DL-61] by default a run after a defect builds again', async () => {
    let attempts = 0;
    const app = wire(
      {
        config: () => {
          attempts += 1;
          if (attempts === 1) return Promise.reject(new Error('boom'));
          return { url: 'https://x' };
        },
      },
      { retryFailedBuild: true },
    );
    expect(defectOf(await run(app.deps))).toStrictEqual(new Error('boom'));
    valueOf(await run(app.deps));
    expect(attempts).toBe(2);
  });

  it('[DL-61][DV-34] with false a typed failure is kept and re-reported without running a factory', async () => {
    const { counter, failure, config } = flaky();
    const app = wire({ config }, { retryFailedBuild: false });
    expect(failureOf(await run(app.deps))).toBe(failure);
    expect(failureOf(await run(app.deps))).toBe(failure);
    expect(counter.attempts).toBe(1);
  });

  it('[DL-61][DV-34] with false a defect is kept and re-reported', async () => {
    let attempts = 0;
    const boom = new Error('boom');
    const app = wire(
      {
        config: () => {
          attempts += 1;
          if (attempts === 1) return Promise.reject(boom);
          return { url: 'https://x' };
        },
      },
      { retryFailedBuild: false },
    );
    expect(defectOf(await run(app.deps))).toBe(boom);
    expect(defectOf(await run(app.deps))).toBe(boom);
    expect(attempts).toBe(1);
  });

  it('[DL-61][DV-34] with false the entries built before the failure are released once and the kept failure releases nothing more', async () => {
    const log: string[] = [];
    const app = wire(
      {
        a: () => acquire(log, 'a'),
        config: (_deps: { readonly a: unknown }): Promise<number> =>
          Promise.reject(new Error('bad config')),
      },
      { retryFailedBuild: false },
    );
    expect(defectOf(await run(app.deps))).toStrictEqual(new Error('bad config'));
    expect(defectOf(await run(app.deps))).toStrictEqual(new Error('bad config'));
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual(['acquire a', 'release a']);
  });

  it('[DL-61][DV-34] with false a disposed wiring reports the disposal, not the kept failure', async () => {
    const { config } = flaky();
    const app = wire({ config }, { retryFailedBuild: false });
    failureOf(await run(app.deps));
    await app[Symbol.asyncDispose]();
    const reason = reasonOf(await run(app.deps));
    expect(reason).toBeInstanceOf(Error);
    expect(reason).toMatchObject({ name: 'WireDisposedError', message: 'wire: disposed' });
  });

  it('[DL-61][DV-34] with false a successful build is still kept as usual', async () => {
    let runs = 0;
    const app = wire(
      {
        a: () => {
          runs += 1;
          return { n: 1 };
        },
      },
      { retryFailedBuild: false },
    );
    const first = valueOf(await run(app.deps));
    const second = valueOf(await run(app.deps));
    expect(second).toBe(first);
    expect(runs).toBe(1);
  });

  it.each([true, false])(
    '[DL-61] concurrent first runs share one build when retryFailedBuild is %s',
    async (retryFailedBuild) => {
      const slow = gate();
      const failure = new RetryConfigInvalid({ field: 'URL' });
      let attempts = 0;
      const app = wire(
        {
          config: (_deps: object, { use }: FactoryContext<RetryConfigInvalid>) =>
            use(
              op<{ errors: RetryConfigInvalid }>('config')(async (ctx) => {
                attempts += 1;
                await slow.promise;
                return ctx.fail(failure);
              }),
            ),
        },
        { retryFailedBuild },
      );
      const one = early(run(app.deps));
      const two = early(run(app.deps));
      await flushAll();
      slow.resolve();
      expect(failureOf(await one)).toBe(failure);
      expect(failureOf(await two)).toBe(failure);
      expect(attempts).toBe(1);
    },
  );

  it('[DL-61][DV-34] an abandoned build is never kept, even with false', async () => {
    let attempts = 0;
    const app = wire(
      {
        config: async (_deps: object, { signal }: { readonly signal: AbortSignal }) => {
          attempts += 1;
          if (attempts === 1) await untilAborted(signal);
          return { url: 'https://x' };
        },
      },
      { retryFailedBuild: false },
    );
    const abandoned = await run(
      scope(
        async (children) => {
          const task = children.spawn(app.deps);
          await flushAll();
          task.abort(new Error('caller gave up'));
          return task.done;
        },
        { onExit: 'abort' },
      ),
    );
    expect(reasonOf(valueOf(abandoned))).toStrictEqual(new Error('caller gave up'));
    expect(valueOf(await run(app.deps)).config).toStrictEqual({ url: 'https://x' });
    expect(attempts).toBe(2);
  });

  it('[DL-61][DV-34] the defaults are named', async () => {
    expect(WIRE_DEFAULTS.retryFailedBuild).toBe(true);
    const { counter, config } = flaky();
    const app = wire({ config }, {});
    failureOf(await run(app.deps));
    valueOf(await run(app.deps));
    expect(counter.attempts).toBe(2);
  });

  it('[DL-61] the option type is boolean only', () => {
    const accepted: WireOptions[] = [{ retryFailedBuild: true }, { retryFailedBuild: false }];
    // @ts-expect-error -- retryFailedBuild is a boolean
    const rejected: WireOptions = { retryFailedBuild: 'no' };
    expect(accepted).toHaveLength(2);
    expect(rejected).toBeDefined();
  });
});
