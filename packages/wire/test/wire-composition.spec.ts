import { describe, expect, it } from '@rstest/core';
import { op, panic, provide, run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { Factories } from '../src/index.ts';
import { virtualClock } from './support/clock.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { acquire } from './support/resources.ts';

describe('wire/build', () => {
  it('[B-LayerRef-coreconc02-04] a handle replaces the old lazy recipe for a warm container', async () => {
    const log: string[] = [];
    const app = wire({ r: () => acquire(log, '1') });
    expect(log).toStrictEqual([]);
    const callerA = op('callerA')(async (ctx) => (await ctx.use(app)).r.name);
    const callerB = op('callerB')(async (ctx) => (await ctx.use(app)).r.name);
    expect(assertOk(await run(callerA, {}))).toBe('1');
    expect(assertOk(await run(callerB, {}))).toBe('1');
    expect(log).toStrictEqual(['acquire 1']);
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual(['acquire 1', 'release 1']);
  });

  it('[B-Context-coreother02-04] a deferred default dependency inside deps', async () => {
    let expensiveBuilds = 0;
    const lazyDefault = (() => {
      let cached: { readonly value: number } | undefined;
      return () => {
        if (cached === undefined) {
          expensiveBuilds += 1;
          cached = { value: 42 };
        }
        return cached;
      };
    })();
    const app = wire({ clock: () => lazyDefault });
    const deps = assertOk(await run(app));
    const copy = { ...deps };
    expect(expensiveBuilds).toBe(0);
    for (let i = 0; i < 5; i += 1) {
      expect(copy.clock().value).toBe(42);
    }
    expect(expensiveBuilds).toBe(1);
  });

  it('[B-Logger-coreother03-01] a wired log port is local to the deps object', async () => {
    interface Log {
      info: (message: string, fields: Record<string, unknown>) => void;
    }
    const recorded: string[] = [];
    const original: string[] = [];
    const recorder: Log = { info: (message) => void recorded.push(message) };
    const originalLog: Log = { info: (message) => void original.push(message) };
    const target = op<{ deps: { log: Log } }>('target')(async (ctx) => {
      ctx.deps.log.info('x', { k: 1 });
      return Promise.resolve();
    });
    const app = wire({ log: () => recorder });
    assertOk(await run(target, assertOk(await run(app))));
    expect(recorded).toStrictEqual(['x']);
    expect(original).toStrictEqual([]);
    assertOk(await run(target, { log: originalLog }));
    expect(original).toStrictEqual(['x']);
    expect(recorded).toStrictEqual(['x']);
  });

  it('[B-DateTime-coreother02-03] a time zone dep gives the same answer wired or provided', async () => {
    const clock = virtualClock(0);
    const format = op<{ deps: { timeZone: string } }>('format')(async (ctx) =>
      Promise.resolve(
        new Intl.DateTimeFormat('en-US', {
          timeZone: ctx.deps.timeZone,
          dateStyle: 'short',
          timeStyle: 'short',
          hourCycle: 'h23',
        }).format(new Date(ctx.now())),
      ),
    );
    const app = wire({ timeZone: () => 'Pacific/Auckland' });
    const wired = assertOk(await run(format, assertOk(await run(app)), { clock }));
    const provided = assertOk(
      await run(provide(format, { timeZone: 'Pacific/Auckland' }), {}, { clock }),
    );
    expect(wired).toBe(provided);
    expect(wired).toContain('12:00');
    expect(wired).toContain('1/1/70');
  });

  it('[Q-RP-02] router composition root and whole-graph override for tests', async () => {
    interface Secrets {
      get: (name: string) => string;
    }
    const started: string[] = [];
    function routerFactories(secretValue: string) {
      return {
        config: () => {
          started.push('config');
          return { region: 'eu' };
        },
        secrets: ({ config }: { readonly config: { readonly region: string } }): Secrets => {
          started.push('secrets');
          return { get: (name) => `${config.region}:${name}:${secretValue}` };
        },
        targets: ({ secrets }: { readonly secrets: Secrets }) => {
          started.push('targets');
          const cache = new Map<string, string>();
          return {
            cache,
            lookup(name: string): string {
              const known = cache.get(name);
              if (known !== undefined) return known;
              const fresh = secrets.get(name);
              cache.set(name, fresh);
              return fresh;
            },
          };
        },
      };
    }
    const app = wire(routerFactories('real'));
    const handler = op('handler')(async (ctx) => (await ctx.use(app)).targets);
    const first = assertOk(await run(handler, {}));
    first.lookup('k');
    const second = assertOk(await run(handler, {}));
    expect(started).toStrictEqual(['config', 'secrets', 'targets']);
    expect(second).toBe(first);
    expect(second.cache.size).toBe(1);

    started.length = 0;
    const fake: Secrets = { get: (name) => `fake:${name}` };
    const overridden = wire({ ...routerFactories('real'), secrets: () => fake });
    const deps = assertOk(await run(overridden));
    expect(started).toStrictEqual(['config', 'targets']);
    expect(deps.targets.lookup('k')).toBe('fake:k');
  });

  it('[Q-P3-24] a server fails fast by running the wiring at start', async () => {
    const app = wire({
      config: (): string => {
        return panic(new Error('bad env'));
      },
    });
    const outcome = await run(app);
    expect(defectOf(outcome)).toStrictEqual(new Error('bad env'));
  });

  it('[DL-32] invalid input', () => {
    // @ts-expect-error -- a plain value is not a factory
    expect(() => wire({ a: 5 })).toThrow(TypeError);
    // @ts-expect-error -- null is not a factory map
    expect(() => wire(null)).toThrow(TypeError);
    // @ts-expect-error -- a factory is missing for key b
    const missing: Factories<{ a: number; b: string }> = { a: () => 1 };
    // @ts-expect-error -- the factory value type does not match the key type
    const wrongType: Factories<{ a: number }> = { a: () => 'x' };
    const complete: Factories<{ a: number; b: string }> = { a: () => 1, b: () => 'x' };
    expect(() => wire(complete)).not.toThrow();
    expect([missing, wrongType]).toHaveLength(2);
  });
});
