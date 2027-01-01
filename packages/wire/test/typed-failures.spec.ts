/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { op, provide, run, scope } from '@better-effect/core';
import type { ErrorOf, ValueOf } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { early, flushAll, untilAborted } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import { defectOf, reasonOf } from './support/outcomes.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import { onAbort } from '../../kernel/test/support/ops.ts';
import { tolerate } from './support/provisional-log.ts';
import { acquire } from './support/resources.ts';
import {
  ConfigInvalid,
  TlsUnavailable,
  invalidUrl,
  parseConfig,
} from './support/typed-failures.ts';
import type { Url } from './support/typed-failures.ts';
import { expectMutual } from './support/types.ts';

describe('wire/typed-failures', () => {
  it('[DL-32] fail on the factory context ends the run of deps with that failure', async () => {
    const failure = invalidUrl();
    const app = wire({
      config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>) => fail(failure),
    });
    const reading = op<{ errors: ConfigInvalid }>('reading')(async (ctx) => ctx.use(app));
    expect(assertFailure(await run(reading, {}))).toBe(failure);
    expect(assertFailure(await run(app))).toBe(failure);
    expectMutual<ValueOf<typeof app>, { readonly config: never }>();
    expectMutual<ErrorOf<typeof app>, ConfigInvalid>();
  });

  it('[DL-32] use on the factory context yields the value of an op that succeeds', async () => {
    let runs = 0;
    const config = op('config')(async () => {
      runs += 1;
      return Promise.resolve({ url: 'https://x' });
    });
    const app = wire({ config: async (_deps: object, { use }: FactoryContext) => use(config) });
    const first = assertOk(await run(app));
    const second = assertOk(await run(app));
    expect(first.config).toStrictEqual({ url: 'https://x' });
    expect(second).toBe(first);
    expect(runs).toBe(1);
  });

  it('[R3-B-05] entries built before the typed failure are disposed in reverse order and the failure is not cached', async () => {
    const log: string[] = [];
    let attempts = 0;
    const last = op<{ errors: ConfigInvalid }>('c')(async (ctx) => {
      attempts += 1;
      if (attempts === 1) return ctx.fail(invalidUrl());
      log.push('c ok');
      return Promise.resolve('c');
    });
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }) => acquire(log, 'b'),
      c: async (_deps: { readonly b: unknown }, { use }: FactoryContext<ConfigInvalid>) =>
        use(last),
    });
    const first = await run(app);
    expect(assertFailure(first)).toBeInstanceOf(ConfigInvalid);
    expect(log).toStrictEqual(['acquire a', 'acquire b', 'release b', 'release a']);
    log.length = 0;
    assertOk(await run(app));
    expect(log).toStrictEqual(['acquire a', 'acquire b', 'c ok']);
  });

  it('[DL-32] a typed failure and a defect are told apart', async () => {
    const typed = wire({
      config: async (_deps: object, { use }: FactoryContext<ConfigInvalid>) =>
        use(parseConfig(() => true)),
    });
    const crashing = wire({
      config: (): string => assert.fail(new Error('boom')),
    });
    expect(assertFailure(await run(typed))).toBeInstanceOf(ConfigInvalid);
    expect(defectOf(await run(crashing))).toStrictEqual(new Error('boom'));
  });

  it('[Q-RP-02] the op run by use receives the build signal', async () => {
    const log: string[] = [];
    let seen: unknown;
    const waiting = op('waiting')<never>(async (ctx) => {
      onAbort(ctx.signal, () => {
        seen = ctx.signal.reason;
      });
      return untilAborted(ctx.signal);
    });
    const app = wire({
      a: () => acquire(log, 'a'),
      waiting: async (_deps: { readonly a: unknown }, { use }: FactoryContext) => use(waiting),
    });
    const reason = new Error('R');
    const ended = await run(
      scope(
        async (children) => {
          const task = children.spawn(app);
          await flushAll();
          task.abort(reason);
          return task.done;
        },
        { onExit: 'abort' },
      ),
    );
    expect(reasonOf(assertOk(ended))).toBe(reason);
    expect(seen).toBe(reason);
    expect(log).toStrictEqual(['acquire a', 'release a']);
  });

  it('[DL-32] a factory hands the deps it read to the op it uses', async () => {
    const needsConfig = op<{ errors: TlsUnavailable; deps: { config: Url } }>('needsConfig')(async (
      ctx,
    ) => {
      if (!ctx.deps.config.url.startsWith('https')) return ctx.fail(new TlsUnavailable());
      return Promise.resolve('client');
    });
    const build = (url: string) =>
      wire({
        config: () => ({ url }),
        client: async (
          { config }: { readonly config: Url },
          { use }: FactoryContext<TlsUnavailable>,
        ) => use(provide(needsConfig, { config })),
      });
    expect(assertFailure(await run(build('http://x')))).toBeInstanceOf(TlsUnavailable);
    expect(assertOk(await run(build('https://x'))).client).toBe('client');
  });

  it('[DL-32] [regression] a fail in an attempt that read an unbuilt dep parks it and does not end the build', async () => {
    const clock = virtualClock();
    const offered: string[] = [];
    const app = wire({
      client: async (deps: { readonly config: Url }, { fail }: FactoryContext<ConfigInvalid>) => {
        offered.push(typeof fail);
        await tolerate(() => deps.config);
        if (offered.length === 1) return fail(new ConfigInvalid({ field: 'config' }));
        return `client of ${deps.config.url}`;
      },
      config: async () => {
        await clock.sleep(5);
        return { url: 'https://x' };
      },
    });
    const pending = early(run(app));
    await flushAll();
    await clock.advance(5);
    expect(assertOk(await pending).client).toBe('client of https://x');
    expect(offered).toStrictEqual(['function', 'function']);
  });

  it('[DL-32] a fail the factory catches still ends the build', async () => {
    const failure = invalidUrl();
    const app = wire({
      config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>): string => {
        assert.throws(() => fail(failure));
        return 'swallowed';
      },
    });
    expect(assertFailure(await run(app))).toBe(failure);
  });

  it('[DL-32] use of an op that throws ends the build in a defect', async () => {
    const boom = new Error('boom');
    const crash = op('crash')(async (): Promise<number> => Promise.reject(boom));
    const app = wire({ crash: async (_deps: object, { use }: FactoryContext) => use(crash) });
    expect(defectOf(await run(app))).toBe(boom);
  });

  it('[DL-32] a factory op returning a rejected promise or throwing synchronously is a defect', async () => {
    const rejected = wire({ r: async () => Promise.reject(new Error('rejected')) });
    const thrown = wire({
      r: (): string => assert.fail(new Error('thrown')),
    });
    expect(defectOf(await run(rejected))).toStrictEqual(new Error('rejected'));
    expect(defectOf(await run(thrown))).toStrictEqual(new Error('thrown'));
  });
});
