/*
# Feature: wire/retry-failed-build (packages/wire, src/wire.ts)

`wire(map, { retryFailedBuild })` decides what happens after a build ended in a typed failure or a defect. `true` (the default, `WIRE_DEFAULTS.retryFailedBuild`): nothing is kept and the next run builds again. `false`: the failed result is kept and every later run gets the same failure or defect without running a factory, until the wiring is disposed. A build that was abandoned (every caller left) is never kept (DL-61, DV-34, D-08). No ledger row exists; scenarios are tagged @DL-61 and @DV-34.
Background:
  Given a factory `config` that fails `RetryConfigInvalid` on its first attempt and succeeds on later ones, and a counter of attempts

@DL-61 @new
Scenario: by default a run after a typed failure builds again
  Given `wire({ config })` without options
  When deps runs twice in sequence
  Then the first outcome is a failure RetryConfigInvalid, the second is ok, and the factory ran twice

@DL-61 @new
Scenario: by default a run after a defect builds again
  Given a factory that throws 'boom' on its first attempt, with `retryFailedBuild: true` written out
  When deps runs twice in sequence
  Then the first outcome is a defect 'boom', the second is ok, and the factory ran twice

@DL-61 @DV-34 @new
Scenario: with false a typed failure is kept and re-reported without running a factory
  Given `wire({ config }, { retryFailedBuild: false })`
  When deps runs twice in sequence
  Then both outcomes are failures carrying the identical RetryConfigInvalid object, and the factory ran once

@DL-61 @DV-34 @new
Scenario: with false a defect is kept and re-reported
  Given a factory that throws 'boom' on its first attempt, with `retryFailedBuild: false`
  When deps runs twice in sequence
  Then both outcomes are defects carrying the identical thrown value, and the factory ran once

@DL-61 @DV-34 @new
Scenario: with false the entries built before the failure are released once and the kept failure releases nothing more
  Given `a` with a logging disposer and `config` that fails, with `retryFailedBuild: false`
  When deps runs twice, then the wiring is disposed
  Then the log is acquire a, release a, and nothing is acquired or released after that

@DL-61 @DV-34 @new
Scenario: with false a disposed wiring reports the disposal, not the kept failure
  Given a wiring with `retryFailedBuild: false` whose build failed
  When it is disposed and deps runs again
  Then the outcome is aborted with the disposal reason

@DL-61 @DV-34 @new
Scenario: with false a successful build is still kept as usual
  Given `retryFailedBuild: false` and factories that all succeed
  When deps runs twice
  Then both outcomes are ok with the identical deps object, and each factory ran once

@DL-61 @new
Scenario: concurrent first runs share one build in both modes
  Given a slow factory that fails, and two runs of deps started before it settles
  When the factory fails, for `retryFailedBuild` true and for false
  Then both runs get the same failure and the factory ran once

@DL-61 @DV-34 @new
Scenario: an abandoned build is never kept, even with false
  Given a factory that waits on its build signal, with `retryFailedBuild: false`
  When the only caller aborts its run while the build is pending, and deps runs again
  Then the first run is aborted, and the second run builds again and is ok

@DL-61 @DV-34 @new
Scenario: the defaults are named
  Then `WIRE_DEFAULTS.retryFailedBuild` is `true`, and a wiring built with `empty options behaves like the default

@DL-61 @new
Scenario: the option type is boolean only
  Then `retryFailedBuild: true` and `retryFailedBuild: false` compile, and `retryFailedBuild: 'no'` is a type error (type test)

Unit tests are generated from this BDD description.
*/
/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { op, run, NamedError } from '@better-effect/core';
import { WIRE_DEFAULTS, wire } from '../src/index.ts';
import type { FactoryContext, WireOptions } from '../src/index.ts';
import { early, flushAll, gate, untilAborted } from './support/async.ts';
import { defectOf, failureOf, reasonOf, valueOf } from './support/outcomes.ts';
import { acquire } from './support/resources.ts';

class RetryConfigInvalid extends NamedError('RetryConfigInvalid')<{
  readonly field: string;
}> {}

/** A `config` factory that fails typed on its first attempt and succeeds afterwards. */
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
    expect(valueOf(await run(app.deps)).config).toEqual({ url: 'https://x' });
    expect(counter.attempts).toBe(2);
  });

  it('[DL-61] by default a run after a defect builds again', async () => {
    let attempts = 0;
    const app = wire(
      {
        config: () => {
          attempts += 1;
          if (attempts === 1) throw new Error('boom');
          return { url: 'https://x' };
        },
      },
      { retryFailedBuild: true },
    );
    expect(defectOf(await run(app.deps))).toEqual(new Error('boom'));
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
          if (attempts === 1) throw boom;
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
    await run(app.deps);
    await run(app.deps);
    await app[Symbol.asyncDispose]();
    expect(log).toEqual(['acquire a', 'release a']);
  });

  it('[DL-61][DV-34] with false a disposed wiring reports the disposal, not the kept failure', async () => {
    const { config } = flaky();
    const app = wire({ config }, { retryFailedBuild: false });
    failureOf(await run(app.deps));
    await app[Symbol.asyncDispose]();
    expect(reasonOf(await run(app.deps))).toEqual(new Error('wire: disposed'));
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
    const controller = new AbortController();
    const pending = early(run(app.deps, {}, { signal: controller.signal }));
    await flushAll();
    controller.abort(new Error('caller gave up'));
    expect(reasonOf(await pending)).toEqual(new Error('caller gave up'));
    expect(valueOf(await run(app.deps)).config).toEqual({ url: 'https://x' });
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
