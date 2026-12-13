/* eslint-disable @typescript-eslint/unbound-method -- OpContext members are written as methods and are meant to be destructured by bodies */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { map, mapError, orElse, tap } from '../src/transform.ts';
import type { Op } from '../../kernel/src/types.ts';
import { spy } from '../../kernel/test/support/ops.ts';

class ConfigProblem extends NamedError('ConfigProblem')<{
  path: string;
  reason: 'missing' | 'invalid';
  message: string;
}> {}

const returns = <A>(value: A): Op<A> => op('returns')(async () => Promise.resolve(value));

type Env = Readonly<Record<string, string | undefined>>;

const readKey = (name: string, env: Env): Op<string, ConfigProblem> =>
  op<{ errors: ConfigProblem }>('readKey')(async ({ fail }) => {
    const value = env[name];
    if (value === undefined) {
      return fail(
        new ConfigProblem({
          path: name,
          reason: 'missing',
          message: `config ${name} is missing`,
        }),
      );
    }
    if (!/^\d+$/.test(value)) {
      return fail(
        new ConfigProblem({
          path: name,
          reason: 'invalid',
          message: `config ${name} is invalid`,
        }),
      );
    }
    return Promise.resolve(value);
  });

describe('core/transform', () => {
  interface Counters {
    source: number;
    f: number;
    g: number;
    h: number;
  }
  const lazyRows: readonly {
    readonly expression: string;
    readonly build: (
      source: Op<string, string>,
      f: (v: string) => string,
      g: (e: string) => string,
      h: (v: string) => string,
      r: (e: string) => Op<string>,
    ) => unknown;
  }[] = [
    { expression: 'map(source, f)', build: (source, f) => map(source, f) },
    {
      expression: 'mapError(source, f)',
      build: (source, f) => mapError(source, f),
    },
    { expression: 'tap(source, f)', build: (source, f) => tap(source, f) },
    {
      expression: 'orElse(source, f)',
      build: (source, _f, _g, _h, r) => orElse(source, r),
    },
    {
      expression: 'map(orElse(mapError(source, g), f), h)',
      build: (source, _f, g, h, r) => map(orElse(mapError(source, g), r), h),
    },
  ];
  for (const row of lazyRows) {
    it(`[B-Config-coreother01-13] building a combinator runs nothing (${row.expression})`, () => {
      const counters: Counters = { source: 0, f: 0, g: 0, h: 0 };
      const source: Op<string, string> = op<{ errors: string }>('source')(({ fail }) => {
        counters.source += 1;
        return fail('x');
      });
      const built = row.build(
        source,
        (v) => {
          counters.f += 1;
          return v;
        },
        (e) => {
          counters.g += 1;
          return e;
        },
        (v) => {
          counters.h += 1;
          return v;
        },
        (e) => {
          counters.f += 1;
          return returns(e);
        },
      );
      expect(typeof built).toBe('function');
      expect(counters).toStrictEqual({ source: 0, f: 0, g: 0, h: 0 });
    });
  }

  it('[B-Config-coreother01-13] each run calls the source once and each callback at most once', async () => {
    const counters: Counters = { source: 0, f: 0, g: 0, h: 0 };
    const source: Op<string, string> = op<{ errors: string }>('source')(({ fail }) => {
      counters.source += 1;
      return fail('x');
    });
    const wrapped = map(
      orElse(
        mapError(source, (e) => {
          counters.g += 1;
          return `${e}g`;
        }),
        (e) => {
          counters.h += 1;
          return returns(`${e}h`);
        },
      ),
      (v) => {
        counters.f += 1;
        return `${v}f`;
      },
    );
    const first = await run(wrapped, {});
    expect(first).toStrictEqual({ kind: 'ok', value: 'xghf' });
    expect(counters).toStrictEqual({ source: 1, f: 1, g: 1, h: 1 });
    await run(wrapped, {});
    expect(counters).toStrictEqual({ source: 2, f: 2, g: 2, h: 2 });
  });

  it('[B-Config-coreother01-08] a handler runs for a missing key and for an invalid value', async () => {
    const seen: ConfigProblem[] = [];
    const recovered = (env: Env): Op<string> =>
      orElse(readKey('PORT', env), (error) => {
        seen.push(error);
        return returns(`default for ${error.message}`);
      });
    const missing = await run(recovered({}), {});
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBeInstanceOf(ConfigProblem);
    expect(seen[0]?.reason).toBe('missing');
    expect(missing.kind).toBe('ok');
    expect(missing.kind === 'ok' ? missing.value : '').toContain('PORT');
    const invalid = await run(recovered({ PORT: 'abc' }), {});
    expect(seen).toHaveLength(2);
    expect(seen[1]?.reason).toBe('invalid');
    expect(invalid.kind === 'ok' ? invalid.value : '').toContain('PORT');
  });

  it('[B-Config-coreother01-08] the handler is not called when the read succeeds, and may return another op', async () => {
    const handler = spy<[ConfigProblem], Op<string, ConfigProblem>>(() =>
      readKey('FALLBACK_PORT', { FALLBACK_PORT: '81' }),
    );
    const present = await run(orElse(readKey('PORT', { PORT: '80' }), handler.fn), {});
    expect(present).toStrictEqual({ kind: 'ok', value: '80' });
    expect(handler.calls).toHaveLength(0);
    const absent = await run(orElse(readKey('PORT', {}), handler.fn), {});
    expect(absent).toStrictEqual({ kind: 'ok', value: '81' });
    expect(handler.calls).toHaveLength(1);
  });

  it('[B-Config-coreother01-08] sequential reads fail with their own path', async () => {
    const env: Env = { HOST: '10' };
    const body = op<{ errors: ConfigProblem }>('body')(async ({ use }) => {
      const host = await use(readKey('HOST', env));
      const port = await use(readKey('PORT', env));
      return `${host}:${port}`;
    });
    const failed = await run(body, {});
    expect(failed.kind).toBe('failure');
    const problem = failed.kind === 'failure' ? failed.error : undefined;
    expect(problem).toBeInstanceOf(ConfigProblem);
    expect(problem?.path).toBe('PORT');
    const recovered = await run(
      orElse(body, (e) => returns(e.path)),
      {},
    );
    expect(recovered).toStrictEqual({ kind: 'ok', value: 'PORT' });
  });
});
