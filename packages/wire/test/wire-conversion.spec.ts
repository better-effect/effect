import { describe, expect, it } from '@rstest/core';
import { run } from '@better-effect/core';
import { wire } from '../src/index.ts';
import { deferred, flushAll } from './support/async.ts';
import { defectOf } from './support/outcomes.ts';
import { assertOk } from '../../kernel/test/support/outcomes.ts';
import { tolerate } from './support/provisional-log.ts';
import { acquire } from './support/resources.ts';

const INVALID_INPUT_MESSAGE = 'wire: factories must be functions';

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

describe('wire/conversion', () => {
  it('[wire-conv:1] [regression] a map that holds a plain value is refused with a TypeError and its own message', () => {
    expect(() => {
      Reflect.apply(wire, undefined, [{ a: 5 }]);
    }).toThrow(new TypeError(INVALID_INPUT_MESSAGE));
    expect(() => {
      Reflect.apply(wire, undefined, [null]);
    }).toThrow(TypeError);
  });

  it('[wire-conv:2] [regression] a dependency cycle names its whole path in the defect message', async () => {
    const app = wire({
      a: ({ b }: { readonly b: string }) => b,
      b: ({ a }: { readonly a: string }) => a,
    });
    const defect = defectOf(await run(app));
    expect(defect).toBeInstanceOf(Error);
    const message = defect instanceof Error ? defect.message : '';
    expect(message).toMatch(/^wire: cycle (a -> b -> a|b -> a -> b)$/);
  });

  it('[wire-conv:3] [new] a dependency cycle is a named failure class that carries its path', async () => {
    const app = wire({
      a: ({ b }: { readonly b: string }) => b,
      b: ({ a }: { readonly a: string }) => a,
    });
    const defect = defectOf(await run(app));
    expect(defect).toMatchObject({ name: 'WireCycleError' });
    const path: unknown = Reflect.get(Object(defect), 'path');
    expect(path).toHaveLength(3);
  });

  it('[wire-conv:4] [regression] a value that arrives after the build closed and fails to dispose does not leak a rejection', async () => {
    const answer = deferred<AsyncDisposable>();
    const boom = new Error('boom');
    const stubborn: AsyncDisposable = {
      [Symbol.asyncDispose]: async () => Promise.reject(new Error('release failed')),
    };
    const app = wire({
      consumer: async (deps: { readonly config: string }) => {
        await tolerate(() => deps.config);
        return answer.promise;
      },
      config: () => 'https://x',
      boom: async (): Promise<never> => Promise.reject(boom),
    });
    const seen = await unhandledDuring(async () => {
      const outcome = await run(app);
      expect(defectOf(outcome)).toBe(boom);
      answer.resolve(stubborn);
      await flushAll();
      await app[Symbol.asyncDispose]();
    });
    expect(seen).toStrictEqual([]);
  });

  it('[wire-conv:5] [regression] a value whose dispose member is not callable ends the build in a TypeError defect', async () => {
    const broken = { [Symbol.asyncDispose]: 1 };
    const app = wire({ broken: () => broken });
    expect(defectOf(await run(app))).toBeInstanceOf(TypeError);
  });

  it('[wire-conv:6] [regression] the build signal stays unaborted after a successful build and after disposal', async () => {
    const log: string[] = [];
    const seen: AbortSignal[] = [];
    const app = wire({
      a: (_deps: object, context: { readonly signal: AbortSignal }) => {
        seen.push(context.signal);
        return acquire(log, 'a');
      },
    });
    assertOk(await run(app));
    expect(seen[0]?.aborted).toBe(false);
    await app[Symbol.asyncDispose]();
    expect(log).toStrictEqual(['acquire a', 'release a']);
    expect(seen[0]?.aborted).toBe(false);
  });
});
