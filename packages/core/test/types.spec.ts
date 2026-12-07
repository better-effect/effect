/* rslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/require-await, @typescript-eslint/no-unused-vars, @typescript-eslint/no-meaningless-void-operator -- the spec states empty deps ({}) and async op bodies on purpose; values exist only for typeof */
/* eslint-disable @typescript-eslint/no-generated-empty-object-type -- the spec states empty deps ({}) and async op bodies on purpose; values exist only for typeof */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { ok } from '../src/index.ts';
import { run } from '../../kernel/src/run.ts';
import type { NamedError } from '../../kernel/src/named-error.ts';
import type {
  AnyOp,
  Deps,
  DepsOfAll,
  ErrorOf,
  HandlerReturn,
  Intersect,
  MemberOf,
  NameOf,
  Op,
  Result,
  Recovered,
  ResultsOf,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunArgs,
  RunContext,
  SpecDeps,
  SpecErrors,
  UnknownTags,
  ValueOf,
  ValuesOf,
} from '../src/index.ts';
import {
  expectAssignable,
  expectEqual,
  expectMutual,
  expectNotAssignable,
  expectType,
  typeOnly,
} from '../../kernel/test/support/expect-type.ts';
import type { KeysOfUnion } from '../../kernel/test/support/expect-type.ts';

type Db = { query(sql: string): string };
type Net = { fetch(url: string): string };
type NotFound = NamedError<'NotFound'>;
type Denied = NamedError<'Denied'>;
type Offline = NamedError<'Offline'>;

const TYPES_SOURCE = readFileSync(new URL('../../kernel/src/types.ts', import.meta.url), 'utf8');

describe('core/types', () => {
  it('[types:ValueOf] the three parameters of an op can be extracted', () => {
    typeOnly(() => {
      type O = Op<number, NotFound | Denied, { db: Db }>;
      expectEqual<ValueOf<O>, number>();
      expectEqual<ErrorOf<O>, NotFound | Denied>();
      expectEqual<Deps<O>, { db: Db }>();
    });
    expect(true).toBe(true);
  });

  it('[types:ErrorOf] an op without declared failures or deps', () => {
    const built = op('built')(async () => 'x');
    typeOnly(() => {
      expectEqual<ValueOf<typeof built>, string>();
      expectEqual<ErrorOf<typeof built>, never>();
      expectEqual<Deps<typeof built>, {}>();
    });
    expect(typeof built).toBe('function');
  });

  it('[types:SpecErrors] an empty spec declares nothing', () => {
    typeOnly(() => {
      expectEqual<SpecErrors<{}>, never>();
      expectEqual<SpecDeps<{}>, {}>();
      expectEqual<SpecErrors<{ errors: NotFound }>, NotFound>();
      expectEqual<SpecDeps<{ deps: { db: Db } }>, { db: Db }>();
    });
    expect(true).toBe(true);
  });

  it('[types:SpecDeps] a spec naming only one half', () => {
    typeOnly(() => {
      expectEqual<SpecErrors<{ deps: { db: Db } }>, never>();
      expectEqual<SpecDeps<{ errors: NotFound }>, {}>();
    });
    expect(true).toBe(true);
  });

  it('[types:RunArgs] deps are optional when none are required', async () => {
    const noDeps: Op<number> = async () => ok(1);
    typeOnly(() => [run(noDeps), run(noDeps, {})]);
    typeOnly(() => {
      expectEqual<RunArgs<{}>, [deps?: {}, ctx?: RunContext]>();
    });
    expect(await run(noDeps)).toEqual({ kind: 'ok', value: 1 });
  });

  it('[types:RunArgs] deps are required when the op needs some', async () => {
    const needsDb: Op<string, never, { db: Db }> = async (deps) => ok(deps.db.query('select 1'));
    const db: Db = { query: (sql) => sql };
    typeOnly(() => {
      expectEqual<RunArgs<{ db: Db }>, [deps: { db: Db }, ctx?: RunContext]>();
    });
    typeOnly(() => [
      // @ts-expect-error -- deps argument is required
      run(needsDb),
      // @ts-expect-error -- "db" is missing
      run(needsDb, {}),
      run(needsDb, { db, extra: 1 }),
    ]);
    expect(await run(needsDb, { db })).toEqual({
      kind: 'ok',
      value: 'select 1',
    });
  });

  it('[types:Intersect] a union becomes an intersection', () => {
    typeOnly(() => {
      expectMutual<Intersect<{ a: 1 } | { b: 2 }>, { a: 1 } & { b: 2 }>();
      expectNotAssignable<
        { a: 1 },
        Intersect<{ a: 1 } | { b: 2 }> extends { a: 1 } ? { b: 2 } : never
      >();
      expectEqual<Intersect<never>, unknown>();
    });
    expect(true).toBe(true);
  });

  it('[types:AnyOp] AnyOp accepts every op', () => {
    typeOnly(() => {
      expectAssignable<AnyOp, Op<number, NotFound, { db: Db }>>();
      expectAssignable<AnyOp, Op<string>>();
      expectEqual<ValueOf<AnyOp>, unknown>();
      expectEqual<ErrorOf<AnyOp>, unknown>();
      expectNotAssignable<AnyOp, () => number>();
    });
    expect(true).toBe(true);
  });

  it('[types:AnyOp] no "any" in the public type text', () => {
    const anyAsType = /:\s*any\b|<any\b|,\s*any\b|\bany\[\]|\bas any\b|\|\s*any\b|&\s*any\b/;
    expect(anyAsType.test(TYPES_SOURCE)).toBe(false);
    expect(TYPES_SOURCE).toMatch(/type AnyOp\s*=\s*Op<unknown,\s*unknown,\s*never>/);
  });

  it('[types:Op] a hand-written function is an op', async () => {
    const hand = async (deps: { n: number }, _ctx?: RunContext) => ok(deps.n + 1);
    typeOnly(() => {
      expectAssignable<Op<number, never, { n: number }>, typeof hand>();
    });
    expect(await run(hand, { n: 1 })).toEqual({ kind: 'ok', value: 2 });
  });

  it('[types:Op] an op has no brand', () => {
    const built = op<{ deps: { n: number } }>('built')(async (ctx) => ctx.deps.n);
    type Plain = (deps: { n: number }, ctx?: RunContext) => Promise<Result<number, never>>;
    type Other = {
      (deps: { n: number }, ctx?: RunContext): Promise<Result<number, never>>;
    };
    typeOnly(() => {
      expectEqual<typeof built, Op<number, never, { n: number }>>();
      expectEqual<Plain, Op<number, never, { n: number }>>();
      expectMutual<Other, Op<number, never, { n: number }>>();
      expectMutual<Op<number, never, { n: number }>, Other>();
    });
    expect(typeof built).toBe('function');
  });

  it('[types:Result] Result narrows on kind', () => {
    typeOnly(() => {
      typeOnly((o: Result<number, NotFound>) => {
        if (o.kind === 'ok') expectType<number>()(o.value);
        if (o.kind === 'failure') expectType<NotFound>()(o.error);
        if (o.kind === 'defect') expectType<unknown>()(o.defect);
        if (o.kind === 'aborted') expectType<unknown>()(o.reason);
      });
    });
    expect(true).toBe(true);
  });

  it('[types:Result] fields exist only on their own kind', () => {
    typeOnly(() => {
      typeOnly((o: Result<number, NotFound>) => {
        if (o.kind === 'failure') {
          // @ts-expect-error -- value belongs to kind "ok"
          void o.value;
          // @ts-expect-error -- defect belongs to kind "defect"
          void o.defect;
          // @ts-expect-error -- reason belongs to kind "aborted"
          void o.reason;
        }
      });
    });
    expect(true).toBe(true);
  });

  it('[types:Result] only losing kinds carry errors', () => {
    type O = Result<number, NotFound>;
    type Ok = Extract<O, { kind: 'ok' }>;
    type Failure = Extract<O, { kind: 'failure' }>;
    type Defect = Extract<O, { kind: 'defect' }>;
    type Aborted = Extract<O, { kind: 'aborted' }>;
    typeOnly(() => {
      expectEqual<'errors' extends keyof Ok ? true : false, false>();
      expectEqual<Failure['errors'], readonly unknown[] | undefined>();
      expectEqual<Defect['errors'], readonly unknown[] | undefined>();
      expectEqual<Aborted['errors'], readonly unknown[] | undefined>();
      expectEqual<{} extends Pick<Failure, 'errors'> ? true : false, true>();
      typeOnly((f: Failure) => {
        // @ts-expect-error -- errors is readonly
        f.errors = [];
      });
    });
    expect(true).toBe(true);
  });

  it('[types:Result] Result uses kind and never _tag', () => {
    typeOnly(() => {
      expectEqual<'_tag' extends KeysOfUnion<Result<number, NotFound>> ? true : false, false>();
      typeOnly((o: Result<number, NotFound>) => {
        // oxlint-disable-next-line @better-effect/no-nonexhaustive-switch -- the switch covers one kind on purpose
        switch (o.kind) {
          case 'ok':
            return 1;
          case 'failure':
            return 2;
          case 'defect':
            return 3;
          case 'aborted':
            return 4;
          default:
            return o satisfies never;
        }
      });
    });
    expect(true).toBe(true);
  });

  it('[types:NameOf] names are collected from a failure union', () => {
    typeOnly(() => {
      expectEqual<NameOf<NotFound | Denied>, 'NotFound' | 'Denied'>();
      expectEqual<NameOf<NotFound | Error>, string>();
      expectEqual<NameOf<never>, never>();
    });
    expect(true).toBe(true);
  });

  it('[types:UnknownTags] unknown handler keys are named', () => {
    type E = NotFound | Denied;
    const fn = () => 0;
    typeOnly(() => {
      expectEqual<UnknownTags<E, { NotFound: typeof fn }>, []>();
      expectEqual<UnknownTags<E, { Nope: typeof fn }>, ['Nope']>();
      expectEqual<UnknownTags<E, { NotFound: typeof fn; Nope: typeof fn }>, ['Nope']>();
    });
    expect(true).toBe(true);
  });

  it('[types:HandlerReturn] handler results are unioned', () => {
    type H = { A: (e: NotFound) => number; B: (e: Denied) => string };
    typeOnly(() => {
      expectEqual<HandlerReturn<H>, number | string>();
    });
    expect(true).toBe(true);
  });

  it('[types:Recovered] handled tags leave the failure union', () => {
    type O = Op<number, NotFound | Denied, { db: Db }>;
    type H = { NotFound: () => number };
    typeOnly(() => {
      expectEqual<ValueOf<Recovered<O, H>>, number>();
      expectEqual<ErrorOf<Recovered<O, H>>, Denied>();
      expectMutual<Deps<Recovered<O, H>>, { db: Db }>();
      expectMutual<Recovered<O, H>, Op<number, Denied, { db: Db }>>();
    });
    expect(true).toBe(true);
  });

  it('[types:Recovered] handling every tag leaves no failures', () => {
    type O = Op<number, NotFound | Denied, { db: Db }>;
    type H = { NotFound: () => number; Denied: () => number };
    typeOnly(() => {
      expectEqual<ValueOf<Recovered<O, H>>, number>();
      expectEqual<ErrorOf<Recovered<O, H>>, never>();
    });
    expect(true).toBe(true);
  });

  it('[types:Recovered] a handler that returns an op adds its failures and deps', () => {
    type O = Op<number, NotFound | Denied, { db: Db }>;
    type H = { NotFound: () => Op<string, Offline, { net: Net }> };
    typeOnly(() => {
      expectEqual<ValueOf<Recovered<O, H>>, number | string>();
      expectEqual<ErrorOf<Recovered<O, H>>, Denied | Offline>();
      expectMutual<Deps<Recovered<O, H>>, { db: Db } & { net: Net }>();
    });
    expect(true).toBe(true);
  });

  it('[types:ReturnedValue] what a callback returned is read as value or op', () => {
    type O = Op<number, NotFound, { db: Db }>;
    typeOnly(() => {
      expectEqual<ReturnedValue<O>, number>();
      expectEqual<ReturnedValue<Promise<string>>, string>();
      expectEqual<ReturnedValue<5>, 5>();
      expectEqual<ReturnedError<O>, NotFound>();
      expectEqual<ReturnedError<Promise<string>>, never>();
      expectEqual<ReturnedDeps<O>, { db: Db }>();
    });
    expect(true).toBe(true);
  });

  it('[types:ReturnedDeps] plain values introduce nothing', () => {
    type A = Op<number, never, { db: Db }>;
    type B = Op<string, never, { net: Net }>;
    typeOnly(() => {
      expectEqual<ReturnedError<5>, never>();
      expectEqual<ReturnedDeps<5>, {}>();
      expectMutual<ReturnedDeps<A | B>, { db: Db } & { net: Net }>();
    });
    expect(true).toBe(true);
  });

  it('[types:MemberOf] a tuple of ops', () => {
    type A = Op<number, NotFound, { db: Db }>;
    type B = Op<string, Denied, { net: Net }>;
    type T = readonly [A, B];
    typeOnly(() => {
      expectEqual<MemberOf<T>, A | B>();
      expectEqual<ValuesOf<T>, [number, string]>();
      expectEqual<ResultsOf<T>, [Result<number, NotFound>, Result<string, Denied>]>();
      expectMutual<DepsOfAll<T>, { db: Db } & { net: Net }>();
    });
    expect(true).toBe(true);
  });

  it('[types:ResultsOf] a record of ops', () => {
    type T = { a: Op<number>; b: Op<string, Denied> };
    type ReadonlyT = { readonly a: Op<number>; readonly b: Op<string, Denied> };
    typeOnly(() => {
      expectEqual<ValuesOf<T>, { a: number; b: string }>();
      expectEqual<ResultsOf<T>, { a: Result<number, never>; b: Result<string, Denied> }>();
      expectEqual<MemberOf<T>, Op<number> | Op<string, Denied>>();
      expectEqual<ValuesOf<ReadonlyT>, { a: number; b: string }>();
      expectEqual<ResultsOf<ReadonlyT>, { a: Result<number, never>; b: Result<string, Denied> }>();
    });
    expect(true).toBe(true);
  });

  it('[types:DepsOfAll] an empty tuple', () => {
    typeOnly(() => {
      expectEqual<ValuesOf<readonly []>, []>();
      expectEqual<DepsOfAll<readonly []>, unknown>();
    });
    expect(true).toBe(true);
  });
});
