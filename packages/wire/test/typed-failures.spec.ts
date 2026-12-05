/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import { describe, expect, it } from '@rstest/core';
import { NamedError, op, provide, recover, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { deferred, early, flushAll, gate, untilAborted } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import type { VirtualClock } from './support/clock.ts';
import { defectOf, failureOf, reasonOf, suppressedOf, valueOf } from './support/outcomes.ts';
import { acquire, failingRelease } from './support/resources.ts';
import { expectMutual } from './support/types.ts';

class ConfigInvalid extends NamedError('ConfigInvalid')<{
  readonly field: string;
}> {}
class TlsUnavailable extends NamedError('TlsUnavailable') {}

interface Url {
  readonly url: string;
}

const invalidUrl = (): ConfigInvalid => new ConfigInvalid({ field: 'URL' });

function parseConfig(shouldFail: () => boolean) {
  return op<{ errors: ConfigInvalid }>('parseConfig')((ctx) => {
    if (shouldFail()) return ctx.fail(invalidUrl());
    return Promise.resolve({ url: 'https://x' });
  });
}

function releasable(log: string[], name: string): Disposable {
  return {
    [Symbol.dispose]: () => {
      log.push(`release ${name}`);
    },
  };
}

const isMissing = (value: unknown): boolean => value === undefined;

async function unhandledDuring(body: () => Promise<void>): Promise<readonly unknown[]> {
  const seen: unknown[] = [];
  const record = (reason: unknown): void => {
    seen.push(reason);
  };
  process.on('unhandledRejection', record);
  try {
    await body();
    await flushAll();
  } finally {
    process.off('unhandledRejection', record);
  }
  return seen;
}

function marking<T>(log: string[], pending: Promise<T>): Promise<T> {
  return early(
    pending.then((outcome) => {
      log.push('outcome');
      return outcome;
    }),
  );
}

interface Siblings {
  readonly z: () => Disposable;
  readonly slow: (deps: object, context: FactoryContext) => Promise<Disposable>;
}

async function endsWithoutSlowSibling(
  kind: 'failure' | 'defect',
  ending: Error,
  depsOf: (siblings: Siblings, clock: VirtualClock) => Op<unknown, unknown>,
): Promise<void> {
  const clock = virtualClock();
  const log: string[] = [];
  const late = deferred<Disposable>();
  let seen: unknown;
  const deps = depsOf(
    {
      z: () => releasable(log, 'z'),
      slow: (_deps, { signal }) => {
        void untilAborted(signal).catch((reason: unknown) => {
          seen = reason;
        });
        return late.promise;
      },
    },
    clock,
  );
  const unhandled = await unhandledDuring(async () => {
    const pending = marking(log, run(deps, {}, { clock }));
    await flushAll();
    await clock.advance(10);
    await flushAll();
    expect(log).toStrictEqual(['release z', 'outcome']);
    const outcome = await pending;
    expect(outcome.kind).toBe(kind);
    expect(kind === 'failure' ? failureOf(outcome) : defectOf(outcome)).toBe(ending);
    expect(suppressedOf(outcome)).toStrictEqual([]);
    expect(seen).toBe(ending);
    late.resolve(releasable(log, 'late'));
    await flushAll();
    await clock.advance(30);
    await flushAll();
    expect(log).toStrictEqual(['release z', 'outcome', 'release late']);
  });
  expect(unhandled).toStrictEqual([]);
}

describe('wire/typed-failures', () => {
  it('[DL-32] fail on the factory context ends the run of deps with that failure', async () => {
    const failure = invalidUrl();
    const app = wire({
      config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>) => fail(failure),
    });
    const reading = op<{ errors: ConfigInvalid }>('reading')((ctx) => ctx.use(app.deps));
    expect(failureOf(await run(reading, {}))).toBe(failure);
    expect(failureOf(await run(app.deps))).toBe(failure);
    expectMutual<typeof app.deps, Op<{ readonly config: never }, ConfigInvalid>>();
  });

  it('[DL-32] use on the factory context yields the value of an op that succeeds', async () => {
    let runs = 0;
    const config = op('config')(() => {
      runs += 1;
      return Promise.resolve({ url: 'https://x' });
    });
    const app = wire({ config: (_deps: object, { use }: FactoryContext) => use(config) });
    const first = valueOf(await run(app.deps));
    const second = valueOf(await run(app.deps));
    expect(first.config).toStrictEqual({ url: 'https://x' });
    expect(second).toBe(first);
    expect(runs).toBe(1);
  });

  it('[R3-B-05] entries built before the typed failure are disposed in reverse order and the failure is not cached', async () => {
    const log: string[] = [];
    let attempts = 0;
    const last = op<{ errors: ConfigInvalid }>('c')((ctx) => {
      attempts += 1;
      if (attempts === 1) return ctx.fail(invalidUrl());
      log.push('c ok');
      return Promise.resolve('c');
    });
    const app = wire({
      a: () => acquire(log, 'a'),
      b: (_deps: { readonly a: unknown }) => acquire(log, 'b'),
      c: (_deps: { readonly b: unknown }, { use }: FactoryContext<ConfigInvalid>) => use(last),
    });
    const first = await run(app.deps);
    expect(failureOf(first)).toBeInstanceOf(ConfigInvalid);
    expect(log).toStrictEqual(['acquire a', 'acquire b', 'release b', 'release a']);
    log.length = 0;
    valueOf(await run(app.deps));
    expect(log).toStrictEqual(['acquire a', 'acquire b', 'c ok']);
  });

  it('[DL-32] a typed failure and a defect are told apart', async () => {
    const typed = wire({
      config: (_deps: object, { use }: FactoryContext<ConfigInvalid>) =>
        use(parseConfig(() => true)),
    });
    const crashing = wire({
      config: (): string => {
        throw new Error('boom');
      },
    });
    expect(failureOf(await run(typed.deps))).toBeInstanceOf(ConfigInvalid);
    expect(defectOf(await run(crashing.deps))).toStrictEqual(new Error('boom'));
  });

  it('[Q-RP-02] the op run by use receives the build signal', async () => {
    const log: string[] = [];
    let seen: unknown;
    const waiting = op('waiting')<never>(async (ctx) => {
      try {
        return await untilAborted(ctx.signal);
      } catch (thrown) {
        seen = thrown;
        throw thrown;
      }
    });
    const app = wire({
      a: () => acquire(log, 'a'),
      waiting: (_deps: { readonly a: unknown }, { use }: FactoryContext) => use(waiting),
    });
    const controller = new AbortController();
    const reason = new Error('R');
    const pending = early(run(app.deps, {}, { signal: controller.signal }));
    await flushAll();
    controller.abort(reason);
    expect(reasonOf(await pending)).toBe(reason);
    expect(seen).toBe(reason);
    expect(log).toStrictEqual(['acquire a', 'release a']);
  });

  it('[DL-32] a factory hands the deps it read to the op it uses', async () => {
    const needsConfig = op<{ errors: TlsUnavailable; deps: { config: Url } }>('needsConfig')((
      ctx,
    ) => {
      if (!ctx.deps.config.url.startsWith('https')) return ctx.fail(new TlsUnavailable());
      return Promise.resolve('client');
    });
    const build = (url: string) =>
      wire({
        config: () => ({ url }),
        client: ({ config }: { readonly config: Url }, { use }: FactoryContext<TlsUnavailable>) =>
          use(provide(needsConfig, { config })),
      });
    expect(failureOf(await run(build('http://x').deps))).toBeInstanceOf(TlsUnavailable);
    expect(valueOf(await run(build('https://x').deps)).client).toBe('client');
  });

  it('[DL-32] a fail in an attempt that read an unbuilt dep parks it and does not end the build', async () => {
    const clock = virtualClock();
    const offered: string[] = [];
    const app = wire({
      client: ({ config }: { readonly config: Url }, { fail }: FactoryContext<ConfigInvalid>) => {
        offered.push(typeof fail);
        if (isMissing(config)) return fail(new ConfigInvalid({ field: 'config' }));
        return `client of ${config.url}`;
      },
      config: async () => {
        await clock.sleep(5);
        return { url: 'https://x' };
      },
    });
    const pending = early(run(app.deps));
    await flushAll();
    await clock.advance(5);
    expect(valueOf(await pending).client).toBe('client of https://x');
    expect(offered).toStrictEqual(['function', 'function']);
  });

  it('[DL-32] a failed build reports without waiting for pending siblings, and disposes what arrives later', async () => {
    const failure = new ConfigInvalid({ field: 'A' });
    await endsWithoutSlowSibling('failure', failure, ({ z, slow }, clock) => {
      const app = wire({
        z,
        a: (_deps: object, { use }: FactoryContext<ConfigInvalid>) =>
          use(
            op<{ errors: ConfigInvalid }>('a')(async (ctx) => {
              await ctx.sleep(10);
              return ctx.fail(failure);
            }),
          ),
        b: (_deps: object, { use }: FactoryContext<TlsUnavailable>) =>
          use(
            op<{ errors: TlsUnavailable }>('b')(async (ctx) => {
              await clock.sleep(30);
              return ctx.fail(new TlsUnavailable());
            }),
          ),
        slow,
      });
      return app.deps;
    });
  });

  it('[DL-32] a build that ends in a defect reports without waiting for pending siblings, and disposes what arrives later', async () => {
    const boom = new Error('boom');
    await endsWithoutSlowSibling('defect', boom, ({ z, slow }, clock) => {
      const app = wire({
        z,
        a: () =>
          clock.sleep(10).then((): never => {
            throw boom;
          }),
        slow,
      });
      return app.deps;
    });
  });

  it('[DL-32] a value from an attempt that read an unbuilt dep and arrives after the build closed is disposed', async () => {
    const log: string[] = [];
    const answer = deferred<Disposable>();
    const boom = new Error('boom');
    let calls = 0;
    const app = wire({
      consumer: ({ config: _config }: { readonly config: Url }) => {
        calls += 1;
        return answer.promise;
      },
      config: () => ({ url: 'https://x' }),
      boom: (): never => {
        throw boom;
      },
    });
    const unhandled = await unhandledDuring(async () => {
      const pending = marking(log, run(app.deps));
      await flushAll();
      expect(log).toStrictEqual(['outcome']);
      const outcome = await pending;
      expect(defectOf(outcome)).toBe(boom);
      expect(suppressedOf(outcome)).toStrictEqual([]);
      answer.resolve(releasable(log, 'consumer'));
      await flushAll();
      expect(log).toStrictEqual(['outcome', 'release consumer']);
    });
    expect(calls).toBe(1);
    expect(unhandled).toStrictEqual([]);
  });

  it('[DL-32] disposing an abandoned value from an attempt that read an unbuilt dep does not hold the outcome', async () => {
    const log: string[] = [];
    const arrival = gate();
    const disposal = gate();
    const lateBoom = new Error('late boom');
    let calls = 0;
    const abandoned: AsyncDisposable = {
      [Symbol.asyncDispose]: async () => {
        log.push('dispose start');
        await disposal.promise;
        log.push('dispose end');
      },
    };
    const app = wire({
      failing: () =>
        arrival.promise.then((): never => {
          throw lateBoom;
        }),
      consumer: ({ config: _config }: { readonly config: Url }) => {
        calls += 1;
        return arrival.promise.then(() => abandoned);
      },
      config: () => ({ url: 'https://x' }),
    });
    const unhandled = await unhandledDuring(async () => {
      const pending = marking(log, run(app.deps));
      await flushAll();
      arrival.resolve();
      await flushAll();
      expect(log.toSorted((left, right) => left.localeCompare(right))).toStrictEqual([
        'dispose start',
        'outcome',
      ]);
      const outcome = await pending;
      expect(defectOf(outcome)).toBe(lateBoom);
      expect(suppressedOf(outcome)).toStrictEqual([]);
      disposal.resolve();
      await flushAll();
      expect(log.at(-1)).toBe('dispose end');
    });
    expect(log.filter((line) => line === 'dispose start')).toHaveLength(1);
    expect(calls).toBe(1);
    expect(unhandled).toStrictEqual([]);
  });

  it('[DL-32] an abandoned value whose disposal throws while the build drains leaves the outcome unchanged', async () => {
    const log: string[] = [];
    const trigger = gate();
    const draining = gate();
    const answer = deferred<Disposable>();
    const failure = invalidUrl();
    const app = wire({
      consumer: ({ config: _config }: { readonly config: Url }) => answer.promise,
      config: () => ({ url: 'https://x' }),
      slowToRelease: (): AsyncDisposable => ({
        [Symbol.asyncDispose]: async () => {
          log.push('drain start');
          await draining.promise;
          log.push('drain end');
        },
      }),
      failing: async (_deps: object, { fail }: FactoryContext<ConfigInvalid>) => {
        await trigger.promise;
        return fail(failure);
      },
    });
    const unhandled = await unhandledDuring(async () => {
      const pending = marking(log, run(app.deps));
      await flushAll();
      trigger.resolve();
      await flushAll();
      answer.resolve({
        [Symbol.dispose]: () => {
          log.push('dispose abandoned');
          throw new Error('late cleanup');
        },
      });
      await flushAll();
      expect(log).toStrictEqual(['drain start', 'dispose abandoned']);
      draining.resolve();
      const outcome = await pending;
      expect(failureOf(outcome)).toBe(failure);
      expect(suppressedOf(outcome)).toStrictEqual([]);
    });
    expect(log).toStrictEqual(['drain start', 'dispose abandoned', 'drain end', 'outcome']);
    expect(unhandled).toStrictEqual([]);
  });

  it('[DL-32] the union of errors comes from the declared factory contexts', async () => {
    const app = wire({
      config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>) => fail(invalidUrl()),
      client: (_deps: object, { fail }: FactoryContext<TlsUnavailable>) =>
        fail(new TlsUnavailable()),
      plain: () => 1,
      quiet: (_deps: object, { signal }) => signal.aborted,
    });
    expectMutual<
      typeof app.deps,
      Op<
        {
          readonly config: never;
          readonly client: never;
          readonly plain: number;
          readonly quiet: boolean;
        },
        ConfigInvalid | TlsUnavailable
      >
    >();
    const handled = recover(app.deps, {
      ConfigInvalid: (failure) => `config:${failure.field}`,
      TlsUnavailable: () => 'tls',
    });
    expect(valueOf(await run(handled))).toBe('config:URL');
  });

  it('[DL-32] a typed failure whose cleanup throws becomes a defect with the failure errors', async () => {
    const log: string[] = [];
    const app = wire({
      a: () => failingRelease(log, 'a', 'cleanup bad'),
      c: ({ a: _a }: { readonly a: unknown }, { fail }: FactoryContext<ConfigInvalid>) =>
        fail(invalidUrl()),
    });
    const outcome = await run(app.deps);
    expect(defectOf(outcome)).toBe('cleanup bad');
    expect(suppressedOf(outcome).some((entry) => entry instanceof ConfigInvalid)).toBe(true);
  });

  it('[DL-32] router config from the environment through use', async () => {
    const env: Record<string, string | undefined> = {};
    const started: string[] = [];
    let configRuns = 0;
    const readSecret = op<{ errors: ConfigInvalid }>('config')((ctx) => {
      configRuns += 1;
      const secret = env['STRIPE_SECRET'];
      if (secret === undefined) return ctx.fail(new ConfigInvalid({ field: 'STRIPE_SECRET' }));
      return Promise.resolve({ secret });
    });
    const app = wire({
      config: (_deps: object, { use }: FactoryContext<ConfigInvalid>) => use(readSecret),
      secrets: ({ config }: { readonly config: { readonly secret: string } }) => {
        started.push('secrets');
        return { value: config.secret };
      },
      targets: ({ config }: { readonly config: { readonly secret: string } }) => {
        started.push('targets');
        return { for: config.secret };
      },
    });
    const failure = failureOf(await run(app.deps));
    expect(failure).toBeInstanceOf(ConfigInvalid);
    expect(failure.field).toBe('STRIPE_SECRET');
    expect(started).toStrictEqual([]);
    env['STRIPE_SECRET'] = 'sk_x';
    const second = valueOf(await run(app.deps));
    expect(started.toSorted((left, right) => left.localeCompare(right))).toStrictEqual([
      'secrets',
      'targets',
    ]);
    expect(valueOf(await run(app.deps))).toBe(second);
    expect(configRuns).toBe(2);
  });

  it('[DL-32] use and fail accept only what the factory context declares', async () => {
    const needsClock = op<{ deps: { clock: number } }>('needsClock')((ctx) =>
      Promise.resolve(ctx.deps.clock),
    );
    const parsed = parseConfig(() => false);
    const refused = (): readonly unknown[] => [
      wire({
        needsDeps: (_deps: object, { use }: FactoryContext) =>
          // @ts-expect-error use takes an op that needs no deps
          use(needsClock),
      }),
      wire({
        undeclared: (_deps: object, { use }: FactoryContext<'unavailable'>) =>
          // @ts-expect-error the context does not declare the error of the op
          use(parsed),
      }),
      wire({
        unannotated: (_deps: object, { use }) =>
          // @ts-expect-error an unannotated context declares no failure
          use(parsed),
      }),
      wire({
        wrongError: (_deps: object, { fail }: FactoryContext<'unavailable'>) =>
          // @ts-expect-error fail takes the failure the context declares
          fail(new TlsUnavailable()),
      }),
    ];
    const complete = wire({
      clock: (_deps: object, { use }: FactoryContext) => use(provide(needsClock, { clock: 7 })),
      config: (_deps: object, { use }: FactoryContext<ConfigInvalid>) => use(parsed),
    });
    expect(typeof refused).toBe('function');
    expect(valueOf(await run(complete.deps))).toStrictEqual({
      clock: 7,
      config: { url: 'https://x' },
    });
  });

  it('[DL-187] a returned two-parameter function is stored, never called', async () => {
    let calls = 0;
    const add = (left: number, right: number): number => {
      calls += 1;
      return left + right;
    };
    const app = wire({ add: () => add });
    const deps = valueOf(await run(app.deps));
    expect(deps.add).toBe(add);
    expect(calls).toBe(0);
    expectMutual<typeof deps.add, (left: number, right: number) => number>();
  });

  it('[DL-187] a returned op is stored as the dependency, never run', async () => {
    let runs = 0;
    const anOp = op('anOp')(() => {
      runs += 1;
      return Promise.resolve(1);
    });
    const app = wire({ anOp: () => anOp });
    const deps = valueOf(await run(app.deps));
    expect(deps.anOp).toBe(anOp);
    expect(runs).toBe(0);
    expectMutual<typeof deps.anOp, typeof anOp>();
  });

  it('[regression][DL-187] a returned one-parameter function is stored, never called', async () => {
    let calls = 0;
    const upper = (name: string): string => {
      calls += 1;
      return name.toUpperCase();
    };
    const app = wire({ upper: () => upper });
    expect(valueOf(await run(app.deps)).upper).toBe(upper);
    expect(calls).toBe(0);
  });

  it('[DL-32] a fail the factory catches still ends the build', async () => {
    const failure = invalidUrl();
    const app = wire({
      config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>): string => {
        try {
          return fail(failure);
        } catch {
          return 'swallowed';
        }
      },
    });
    expect(failureOf(await run(app.deps))).toBe(failure);
  });

  it('[DL-32] use of an op that throws ends the build in a defect', async () => {
    const boom = new Error('boom');
    const crash = op('crash')((): Promise<number> => Promise.reject(boom));
    const app = wire({ crash: (_deps: object, { use }: FactoryContext) => use(crash) });
    expect(defectOf(await run(app.deps))).toBe(boom);
  });

  it('[DL-32] a factory op returning a rejected promise or throwing synchronously is a defect', async () => {
    const rejected = wire({ r: () => Promise.reject(new Error('rejected')) });
    const thrown = wire({
      r: (): string => {
        throw new Error('thrown');
      },
    });
    expect(defectOf(await run(rejected.deps))).toStrictEqual(new Error('rejected'));
    expect(defectOf(await run(thrown.deps))).toStrictEqual(new Error('thrown'));
  });
});
