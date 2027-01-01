import { describe, expect, it } from '@rstest/core';
import { op, provide, recover, run } from '@better-effect/core';
import type { ErrorOf, ValueOf } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { assertFailure, assertOk } from '../../kernel/test/support/outcomes.ts';
import {
  ConfigInvalid,
  TlsUnavailable,
  invalidUrl,
  parseConfig,
} from './support/typed-failures.ts';
import { expectMutual } from './support/types.ts';

describe('wire/typed-failures', () => {
  it('[DL-32] the union of errors comes from the declared factory contexts', async () => {
    const app = wire({
      config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>) => fail(invalidUrl()),
      client: (_deps: object, { fail }: FactoryContext<TlsUnavailable>) =>
        fail(new TlsUnavailable()),
      plain: () => 1,
      quiet: (_deps: object, { signal }) => signal.aborted,
    });
    expectMutual<
      ValueOf<typeof app>,
      {
        readonly config: never;
        readonly client: never;
        readonly plain: number;
        readonly quiet: boolean;
      }
    >();
    expectMutual<ErrorOf<typeof app>, ConfigInvalid | TlsUnavailable>();
    const handled = recover(app, {
      ConfigInvalid: (failure) => `config:${failure.field}`,
      TlsUnavailable: () => 'tls',
    });
    expect(assertOk(await run(handled))).toBe('config:URL');
  });

  it('[DL-32] router config from the environment through use', async () => {
    const env: Record<string, string | undefined> = {};
    const started: string[] = [];
    let configRuns = 0;
    const readSecret = op<{ errors: ConfigInvalid }>('config')(async (ctx) => {
      configRuns += 1;
      const secret = env['STRIPE_SECRET'];
      if (secret === undefined) return ctx.fail(new ConfigInvalid({ field: 'STRIPE_SECRET' }));
      return Promise.resolve({ secret });
    });
    const app = wire({
      config: async (_deps: object, { use }: FactoryContext<ConfigInvalid>) => use(readSecret),
      secrets: ({ config }: { readonly config: { readonly secret: string } }) => {
        started.push('secrets');
        return { value: config.secret };
      },
      targets: ({ config }: { readonly config: { readonly secret: string } }) => {
        started.push('targets');
        return { for: config.secret };
      },
    });
    const failure = assertFailure(await run(app));
    expect(failure).toBeInstanceOf(ConfigInvalid);
    expect(failure.field).toBe('STRIPE_SECRET');
    expect(started).toStrictEqual([]);
    env['STRIPE_SECRET'] = 'sk_x';
    const second = assertOk(await run(app));
    expect(started.toSorted((left, right) => left.localeCompare(right))).toStrictEqual([
      'secrets',
      'targets',
    ]);
    expect(assertOk(await run(app))).toBe(second);
    expect(configRuns).toBe(2);
  });

  it('[DL-32] use and fail accept only what the factory context declares', async () => {
    const needsClock = op<{ deps: { clock: number } }>('needsClock')(async (ctx) =>
      Promise.resolve(ctx.deps.clock),
    );
    const parsed = parseConfig(() => false);
    const refused = (): readonly unknown[] => [
      wire({
        needsDeps: async (_deps: object, { use }: FactoryContext) =>
          // @ts-expect-error -- use takes an op that needs no deps
          use(needsClock),
      }),
      wire({
        undeclared: async (_deps: object, { use }: FactoryContext<'unavailable'>) =>
          // @ts-expect-error -- the context does not declare the error of the op
          use(parsed),
      }),
      wire({
        unannotated: async (_deps: object, { use }) =>
          // @ts-expect-error -- an unannotated context declares no failure
          use(parsed),
      }),
      wire({
        wrongError: (_deps: object, { fail }: FactoryContext<'unavailable'>) =>
          // @ts-expect-error -- fail takes the failure the context declares
          fail(new TlsUnavailable()),
      }),
    ];
    const complete = wire({
      clock: async (_deps: object, { use }: FactoryContext) =>
        use(provide(needsClock, { clock: 7 })),
      config: async (_deps: object, { use }: FactoryContext<ConfigInvalid>) => use(parsed),
    });
    expect(typeof refused).toBe('function');
    expect(assertOk(await run(complete))).toStrictEqual({ clock: 7, config: { url: 'https://x' } });
  });

  it('[DL-187] a returned two-parameter function is stored, never called', async () => {
    let calls = 0;
    const add = (left: number, right: number): number => {
      calls += 1;
      return left + right;
    };
    const app = wire({ add: () => add });
    const deps = assertOk(await run(app));
    expect(deps.add).toBe(add);
    expect(calls).toBe(0);
    expectMutual<typeof deps.add, (left: number, right: number) => number>();
  });

  it('[DL-187] a returned op is stored as the dependency, never run', async () => {
    let runs = 0;
    const anOp = op('anOp')(async () => {
      runs += 1;
      return Promise.resolve(1);
    });
    const app = wire({ anOp: () => anOp });
    const deps = assertOk(await run(app));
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
    expect(assertOk(await run(app)).upper).toBe(upper);
    expect(calls).toBe(0);
  });
});
