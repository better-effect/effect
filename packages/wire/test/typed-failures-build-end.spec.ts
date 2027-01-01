/* eslint-disable @typescript-eslint/no-unused-vars -- factory parameters name the keys a factory reads */
import assert from 'node:assert/strict';
import { describe, expect, it } from '@rstest/core';
import { op, run } from '@better-effect/core';
import type { Op } from '@better-effect/core';
import { wire } from '../src/index.ts';
import type { FactoryContext } from '../src/index.ts';
import { deferred, early, flushAll, gate } from './support/async.ts';
import { virtualClock } from './support/clock.ts';
import type { VirtualClock } from './support/clock.ts';
import { defectOf, suppressedOf } from './support/outcomes.ts';
import { assertFailure } from '../../kernel/test/support/outcomes.ts';
import { onAbort } from '../../kernel/test/support/ops.ts';
import { tolerate } from './support/provisional-log.ts';
import { failingRelease } from './support/resources.ts';
import { ConfigInvalid, TlsUnavailable, invalidUrl } from './support/typed-failures.ts';
import type { Url } from './support/typed-failures.ts';

function releasable(log: string[], name: string): Disposable {
  return {
    [Symbol.dispose]: () => {
      log.push(`release ${name}`);
    },
  };
}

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

async function marking<T>(log: string[], pending: Promise<T>): Promise<T> {
  const outcome = await early(pending);
  log.push('outcome');
  return outcome;
}

interface Siblings {
  readonly z: () => Disposable;
  readonly slow: (deps: object, context: FactoryContext) => Promise<Disposable>;
}

async function expectEndsWithoutSlowSibling(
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
      slow: async (_deps, { signal }) => {
        onAbort(signal, () => {
          seen = signal.reason;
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
    expect(kind === 'failure' ? assertFailure(outcome) : defectOf(outcome)).toBe(ending);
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
  it('[DL-32] a failed build reports without waiting for pending siblings, and disposes what arrives later', async () => {
    const failure = new ConfigInvalid({ field: 'A' });
    await expectEndsWithoutSlowSibling('failure', failure, ({ z, slow }, clock) => {
      const app = wire({
        z,
        a: async (_deps: object, { use }: FactoryContext<ConfigInvalid>) =>
          use(
            op<{ errors: ConfigInvalid }>('a')(async (ctx) => {
              await ctx.sleep(10, { signal: ctx.signal });
              return ctx.fail(failure);
            }),
          ),
        b: async (_deps: object, { use }: FactoryContext<TlsUnavailable>) =>
          use(
            op<{ errors: TlsUnavailable }>('b')(async (ctx) => {
              await clock.sleep(30, { signal: ctx.signal });
              return ctx.fail(new TlsUnavailable());
            }),
          ),
        slow,
      });
      return app;
    });
  });

  it('[DL-32] a build that ends in a defect reports without waiting for pending siblings, and disposes what arrives later', async () => {
    const boom = new Error('boom');
    await expectEndsWithoutSlowSibling('defect', boom, ({ z, slow }, clock) => {
      const app = wire({
        z,
        a: async () => {
          await clock.sleep(10);
          return assert.fail(boom);
        },
        slow,
      });
      return app;
    });
  });

  it('[DL-32] [regression] a value from an attempt that read an unbuilt dep and arrives after the build closed is disposed', async () => {
    const log: string[] = [];
    const answer = deferred<Disposable>();
    const boom = new Error('boom');
    let calls = 0;
    const app = wire({
      consumer: async (deps: { readonly config: Url }) => {
        calls += 1;
        await tolerate(() => deps.config);
        return answer.promise;
      },
      config: () => ({ url: 'https://x' }),
      boom: (): never => assert.fail(boom),
    });
    const unhandled = await unhandledDuring(async () => {
      const pending = marking(log, run(app));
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

  it('[DL-32] [regression] disposing an abandoned value from an attempt that read an unbuilt dep does not hold the outcome', async () => {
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
      failing: async () => {
        await arrival.promise;
        return assert.fail(lateBoom);
      },
      consumer: async (deps: { readonly config: Url }) => {
        calls += 1;
        await tolerate(() => deps.config);
        await arrival.promise;
        return abandoned;
      },
      config: () => ({ url: 'https://x' }),
    });
    const unhandled = await unhandledDuring(async () => {
      const pending = marking(log, run(app));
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
      consumer: async ({ config: _config }: { readonly config: Url }) => answer.promise,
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
      const pending = marking(log, run(app));
      await flushAll();
      trigger.resolve();
      await flushAll();
      answer.resolve({
        [Symbol.dispose]: () => {
          log.push('dispose abandoned');
          assert.fail(new Error('late cleanup'));
        },
      });
      await flushAll();
      expect(log).toStrictEqual(['drain start', 'dispose abandoned']);
      draining.resolve();
      const outcome = await pending;
      expect(assertFailure(outcome)).toBe(failure);
      expect(suppressedOf(outcome)).toStrictEqual([]);
    });
    expect(log).toStrictEqual(['drain start', 'dispose abandoned', 'drain end', 'outcome']);
    expect(unhandled).toStrictEqual([]);
  });

  it('[DL-32] a typed failure whose cleanup throws becomes a defect with the failure errors', async () => {
    const log: string[] = [];
    const app = wire({
      a: () => failingRelease(log, 'a', 'cleanup bad'),
      c: ({ a: _a }: { readonly a: unknown }, { fail }: FactoryContext<ConfigInvalid>) =>
        fail(invalidUrl()),
    });
    const outcome = await run(app);
    expect(defectOf(outcome)).toBe('cleanup bad');
    expect(suppressedOf(outcome)).toContainEqual(expect.any(ConfigInvalid));
  });
});
