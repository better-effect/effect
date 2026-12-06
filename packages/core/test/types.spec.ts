/* rslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/require-await, @typescript-eslint/no-unused-vars, @typescript-eslint/no-meaningless-void-operator -- the spec states empty deps ({}) and async op bodies on purpose; values exist only for typeof */
/* eslint-disable @typescript-eslint/no-generated-empty-object-type -- the spec states empty deps ({}) and async op bodies on purpose; values exist only for typeof */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { ok } from '../src/index.ts';
import { run } from '../../kernel/src/run.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import type {
  AnyOp,
  Clock,
  Deps,
  DepsOfAll,
  ErrorOf,
  HandlerReturn,
  Intersect,
  MemberOf,
  Op,
  OpContext,
  Result,
  Recovered,
  Resource,
  ResourceOptions,
  ResultsOf,
  ReturnedDeps,
  ReturnedError,
  ReturnedValue,
  RunArgs,
  RunContext,
  Scope,
  SleepOptions,
  SpawnOptions,
  SpecDeps,
  SpecErrors,
  TagOf,
  Task,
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

declare module '../../kernel/src/types.ts' {
  interface RunContext {
    readonly span?: number;
  }
}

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
    typeOnly(() => {
      expectEqual<RunArgs<{}>, [deps?: {}, ctx?: RunContext]>();
      // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
      void run(noDeps);
      // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
      void run(noDeps, {});
    });
    expect(await run(noDeps)).toEqual({ kind: 'ok', value: 1 });
  });

  it('[types:RunArgs] deps are required when the op needs some', async () => {
    const needsDb: Op<string, never, { db: Db }> = async (deps) => ok(deps.db.query('select 1'));
    const db: Db = { query: (sql) => sql };
    typeOnly(() => {
      expectEqual<RunArgs<{ db: Db }>, [deps: { db: Db }, ctx?: RunContext]>();
      /* rslint-disable @typescript-eslint/no-floating-promises -- the promise is left pending on purpose */
      // @ts-expect-error -- deps argument is required
      void run(needsDb);
      /* rslint-enable @typescript-eslint/no-floating-promises */
      /* rslint-disable @typescript-eslint/no-floating-promises -- the promise is left pending on purpose */
      // @ts-expect-error -- "db" is missing
      void run(needsDb, {});
      /* rslint-enable @typescript-eslint/no-floating-promises */
      const withExtra = { db, extra: 1 };
      // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
      void run(needsDb, withExtra);
    });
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
    const hand = (deps: { n: number }, _ctx?: RunContext) => Promise.resolve(ok(deps.n + 1));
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
          default: {
            const unreachable: never = o;
            return unreachable;
          }
        }
      });
    });
    expect(true).toBe(true);
  });

  it('[types:TagOf] tag literals are collected from a failure union', () => {
    typeOnly(() => {
      expectEqual<TagOf<NotFound | Denied>, 'NotFound' | 'Denied'>();
      expectEqual<TagOf<NotFound | Error>, string>();
      expectEqual<TagOf<never>, never>();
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

  it('[types:Clock] every context field is optional', () => {
    const clock: Clock = { now: () => 0, sleep: () => Promise.resolve() };
    const ctx: RunContext = {
      // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
      signal: new AbortController().signal,
      clock,
      random: () => 0.5,
    };
    typeOnly(() => {
      const empty: RunContext = {};
      void empty;
      expectEqual<{} extends Pick<Clock, 'monotonic'> ? true : false, true>();
      expectEqual<{} extends Pick<Clock, 'now'> ? true : false, false>();
      expectEqual<{} extends Pick<Clock, 'sleep'> ? true : false, false>();
      expectEqual<
        {} extends Pick<RunContext, 'signal' | 'clock' | 'random'> ? true : false,
        true
      >();
      // @ts-expect-error -- random must be a function
      const bad: RunContext = { random: 4 };
      void bad;
    });
    expect(Object.keys(ctx)).toEqual(['signal', 'clock', 'random']);
  });

  it('[types:RunContext] RunContext is open to declaration merging', () => {
    typeOnly(() => {
      const spanned: RunContext = { span: 1 };
      const still: RunContext = {};
      void spanned;
      void still;
      expectEqual<RunContext['span'], number | undefined>();
      expectEqual<RunContext['signal'], AbortSignal | undefined>();
      // @ts-expect-error -- span is a number
      const bad: RunContext = { span: 'x' };
      void bad;
    });
    expect(true).toBe(true);
  });

  it('[types:OpContext] use only accepts ops whose failures and deps fit', () => {
    const body = (
      subOk: Op<number, NotFound, { db: Db }>,
      subDenied: Op<number, Denied, { db: Db }>,
      subNet: Op<number, NotFound, { net: Net }>,
      settled: Result<number, NotFound>,
    ) =>
      op<{ errors: NotFound; deps: { db: Db } }>('types-648')(async (ctx) => {
        await ctx.use(subOk);
        // @ts-expect-error -- Denied is not declared
        await ctx.use(subDenied);
        // @ts-expect-error -- net is not in the deps
        await ctx.use(subNet);
        // @ts-expect-error -- a settled Result is not an op
        await ctx.use(settled);
        return 1;
      });
    typeOnly(() => {
      expectEqual<OpContext<NotFound, { db: Db }>['deps'], { db: Db }>();
      expectEqual<ReturnType<typeof body>, Op<number, NotFound, { db: Db }>>();
    });
    const built = op<{ errors: NotFound }>('built')(async (ctx) => ctx.random());
    expect(typeof built).toBe('function');
  });

  it('[types:OpContext] fail needs declared errors', () => {
    typeOnly(() => {
      expectEqual<Parameters<OpContext<never, {}>['fail']>[0], never>();
      expectEqual<Parameters<OpContext<NotFound, {}>['fail']>[0], NotFound>();
      typeOnly((notFound: NotFound) =>
        op<{ errors: NotFound }>('types-671')(async (ctx) => {
          // @ts-expect-error -- only declared failures can be raised
          ctx.fail('text');
          return ctx.fail(notFound);
        }),
      );
      // eslint-disable-next-line @better-effect/no-floating-op -- the op is built only to check its type and is never run
      op('types-677')(async (ctx) => {
        // @ts-expect-error -- no errors declared
        return ctx.fail(new Error('x'));
      });
    });
    const built = op('built')(async () => 1);
    expect(typeof built).toBe('function');
  });

  it('[types:SleepOptions] sleep options allow a null signal', () => {
    // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
    const signal = new AbortController().signal;
    const a: SleepOptions = { signal: null };
    const b: SleepOptions = { signal };
    const c: SleepOptions = {};
    const d: SleepOptions = { signal: undefined };
    typeOnly(() => {
      expectEqual<SleepOptions['signal'], AbortSignal | null | undefined>();
      // @ts-expect-error -- a string is not a signal
      const bad: SleepOptions = { signal: 'x' };
      void bad;
    });
    expect([a, b, c, d].length).toBe(4);
  });

  it('[types:Scope] scope handle and task shapes', () => {
    typeOnly(() => {
      expectEqual<Task<number, NotFound>['done'], Promise<Result<number, NotFound>>>();
      expectEqual<Task<number, NotFound>['abort'], (reason?: unknown) => void>();
      expectEqual<Scope<NotFound, {}>['size'], number>();
      expectEqual<Scope<NotFound, {}>['signal'], AbortSignal>();
      expectEqual<ReturnType<Scope<NotFound, {}>['abort']>, Promise<void>>();
      expectEqual<{} extends Pick<SpawnOptions, 'key'> ? true : false, true>();
      expectEqual<{} extends Pick<SpawnOptions, 'signal'> ? true : false, true>();
      expectEqual<NonNullable<SpawnOptions['key']>, PropertyKey>();
      expectEqual<NonNullable<SpawnOptions['signal']>, AbortSignal>();
      typeOnly((s: Scope<NotFound, {}>) => {
        // @ts-expect-error -- size is readonly
        s.size = 1;
      });
    });
    expect(true).toBe(true);
  });

  it('[types:Resource] a resource is async-disposable', () => {
    typeOnly(() => {
      expectEqual<Resource<number>['value'], number>();
      expectAssignable<AsyncDisposable, Resource<number>>();
      expectEqual<{} extends Pick<ResourceOptions, 'releaseDeadline'> ? true : false, true>();
      expectEqual<NonNullable<ResourceOptions['releaseDeadline']>, number>();
      typeOnly((r: Resource<number>) => {
        // @ts-expect-error -- value is readonly
        r.value = 2;
      });
    });
    expect(true).toBe(true);
  });

  it('[types:NamedErrorConstructor] tagged constructor argument rules', () => {
    class A extends NamedError('A')<{ n: number }> {}
    class B extends NamedError('B') {}
    typeOnly(() => {
      const a = new A({ n: 1 });
      expectEqual<typeof a.name, 'A'>();
      expectEqual<typeof a.name, 'A'>();
      expectEqual<typeof a.n, number>();
      // @ts-expect-error -- fields are required
      void new A();
      // @ts-expect-error -- n must be a number
      void new A({ n: 'x' });
      void new B();
    });
    expect(new A({ n: 1 }).n).toBe(1);
  });

  it('[types:NamedError] fields are read-only at compile time', () => {
    class A extends NamedError('A')<{ n: number }> {}
    const a = new A({ n: 1 });
    typeOnly(() => {
      // @ts-expect-error -- n is readonly
      a.n = 2;
      // @ts-expect-error -- name is readonly
      a.name = 'x';
    });
    expect(a.name).toBe('A');
  });
});
