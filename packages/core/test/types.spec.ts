/*
# Phase 3 sweep (T-608, DL-27, CF-04): `run` never rejects and resolves the Result: `{ kind: 'ok', value }`, `{ kind: 'failure', error }`, `{ kind: 'defect', defect }` (original thrown object), `{ kind: 'aborted', reason }`, each with optional `errors`. Shorthand `ok(v)` / `err(e)` in a Then line about a run or settle result means the kind forms; since DL-62 asResult / allSettled data use the same kind forms (only `ok` and `failure` there).
Feature: core/types
  As a library user
  I want the type-only surface of the core package to infer the right shapes
  So that op contracts are checked at compile time and no "any" is needed anywhere

  Governing rules: S-core-02, S-core-21, D-36 (no brand), core-A10 (AnyOp spelled with unknown and never).
  No ledger rows: scenarios are tagged by type name. Every scenario is a compile-time check; the spec
  expresses it with assignment-style type assertions plus a tiny runtime smoke where noted.
  Notation: Db = { query(sql: string): string }, NotFound and Denied = NamedError failure classes with tags "NotFound" and "Denied".

  @types:ValueOf @types:ErrorOf @types:Deps @S-core-02
  Scenario: the three parameters of an op can be extracted
    Given an op typed Op<number, NotFound | Denied, { db: Db }>
    Then ValueOf of it is number
    And ErrorOf of it is NotFound | Denied
    And Deps of it is { db: Db }

  @types:ValueOf @types:ErrorOf @types:Deps
  Scenario: an op without declared failures or deps
    Given an op built by op('types-22')(async () => "x")
    Then ValueOf is string, ErrorOf is never and Deps is {}

  @types:SpecErrors @types:SpecDeps
  Scenario: an empty spec declares nothing
    Then SpecErrors of {} is never
    And SpecDeps of {} is {}
    And SpecErrors of { errors: NotFound } is NotFound
    And SpecDeps of { deps: { db: Db } } is { db: Db }

  @types:SpecErrors @types:SpecDeps
  Scenario: a spec naming only one half
    Then SpecErrors of { deps: { db: Db } } is never
    And SpecDeps of { errors: NotFound } is {}

  @types:RunArgs @D-36
  Scenario: deps are optional when none are required
    Then RunArgs of {} is [deps?: {}, ctx?: RunContext]
    And a call run(opWithoutDeps) compiles

  @types:RunArgs @D-36
  Scenario: deps are required when the op needs some
    Then RunArgs of { db: Db } is [deps: { db: Db }, ctx?: RunContext]
    And run(opNeedingDb) with no deps argument is a type error
    And run(opNeedingDb, {}) is a type error because "db" is missing
    And run(opNeedingDb, { db, extra: 1 }) compiles because extra keys are allowed

  @types:Intersect
  Scenario: a union becomes an intersection
    Then Intersect of ({ a: 1 } | { b: 2 }) is { a: 1 } & { b: 2 }
    And Intersect of never is unknown
    # edge: nothing to intersect, no deps required

  @types:AnyOp @D-36 @core-A10
  Scenario: AnyOp accepts every op
    Given AnyOp = Op<unknown, unknown, never>
    Then an Op<number, NotFound, { db: Db }> is assignable to AnyOp
    And an Op<string> with no deps is assignable to AnyOp
    And ValueOf<AnyOp> is unknown and ErrorOf<AnyOp> is unknown

  @types:AnyOp
  Scenario: no "any" in the public type text
    When the spec searches the type-surface source for the word "any" used as a type
    Then there is no match
    # RED-SPEC reads the declaration file and checks the regex for ": any", "<any", "any[]", "as any"

  @types:Op @D-36
  Scenario: a hand-written function is an op
    Given the function (deps: { n: number }, ctx?: RunContext) => Promise.resolve(ok(deps.n + 1))
    Then it is assignable to Op<number, never, { n: number }>
    And run(thatFunction, { n: 1 }) resolves to { kind: 'ok', value: 2 } at run time

  @types:Op
  Scenario: an op has no brand
    Then a plain async function of the same call shape and an op built with op('types-76') have identical type text
    And two structurally equal Op types from different declarations are mutually assignable

  @types:Result @S-core-21 @D-29
  Scenario: Result narrows on kind
    Given o of type Result<number, NotFound>
    Then inside "o.kind === 'ok'" the field value is number
    And inside "o.kind === 'failure'" the field error is NotFound
    And inside "o.kind === 'defect'" the field defect is unknown (DL-62)
    And inside "o.kind === 'aborted'" the field reason is unknown

  @types:Result
  Scenario: fields exist only on their own kind
    Given o of type Result<number, NotFound> narrowed to kind "failure"
    Then reading o.value is a type error
    And reading o.defect is a type error; the field belongs to the defect kind
    And reading o.reason is a type error

  @types:Result @D-04
  Scenario: only losing kinds carry errors
    Then the "ok" branch has no "errors" field
    And the "failure", "defect" and "aborted" branches have an optional readonly errors array of unknown

  @types:Result @S-core-21
  Scenario: Result uses kind and never _tag
    Then "_tag" is not a key of any Result branch
    And an exhaustive switch over o.kind ending in "const never: never = o" compiles

  @types:TagOf
  Scenario: tag literals are collected from a failure union
    Then TagOf of (NotFound | Denied) is "NotFound" | "Denied"
    And TagOf of (NotFound | Error) is string, because a plain Error has name string
    And TagOf of never is never

  @types:Handlers @types:UnknownTags
  Scenario: unknown handler keys are named
    Given E = NotFound | Denied
    Then UnknownTags of E and { NotFound: fn } is []
    And UnknownTags of E and { Nope: fn } is a one-element tuple whose element is "Nope"
    And UnknownTags of E and { NotFound: fn, Nope: fn } names only "Nope"

  @types:HandlerReturn
  Scenario: handler results are unioned
    Given handlers { A: (e) => 1, B: (e) => "s" }
    Then HandlerReturn of them is 1 | "s" widened to number | string by the callbacks' return types

  @types:Recovered
  Scenario: handled tags leave the failure union
    Given op o of type Op<number, NotFound | Denied, { db: Db }> and handlers { NotFound: () => 0 }
    Then Recovered<typeof o, typeof handlers> is Op<number, Denied, { db: Db }>

  @types:Recovered
  Scenario: handling every tag leaves no failures
    Given handlers for both "NotFound" and "Denied" that return numbers
    Then the failure parameter of Recovered is never

  @types:Recovered
  Scenario: a handler that returns an op adds its failures and deps
    Given a handler returning an Op<string, Offline, { net: Net }>
    Then Recovered adds Offline to the failures, string to the value and { net: Net } to the deps

  @types:ReturnedValue @types:ReturnedError @types:ReturnedDeps
  Scenario: what a callback returned is read as value or op
    Then ReturnedValue of an Op<number, NotFound, { db: Db }> is number
    And ReturnedValue of Promise<string> is string
    And ReturnedValue of the plain value 5 is 5 (number literal kept)
    And ReturnedError of that op is NotFound and ReturnedError of Promise<string> is never
    And ReturnedDeps of that op is { db: Db }

  @types:ReturnedError @types:ReturnedDeps
  Scenario: plain values introduce nothing
    Then ReturnedError of 5 is never
    And ReturnedDeps of 5 is {}
    And ReturnedDeps of a union of two ops is the intersection of their deps

  @types:MemberOf @types:ValuesOf @types:ResultsOf @types:DepsOfAll
  Scenario: a tuple of ops
    Given T = readonly [Op<number, NotFound, { db: Db }>, Op<string, Denied, { net: Net }>]
    Then MemberOf<T> is the union of the two op types
    And ValuesOf<T> is [number, string]
    And ResultsOf<T> is [Result<number, NotFound>, Result<string, Denied>]
    And DepsOfAll<T> is { db: Db } & { net: Net }

  @types:MemberOf @types:ValuesOf @types:ResultsOf @types:DepsOfAll
  Scenario: a record of ops
    Given T = { a: Op<number>, b: Op<string, Denied> }
    Then ValuesOf<T> is { a: number, b: string }
    And ResultsOf<T> is { a: Result<number, never>, b: Result<string, Denied> }
    And MemberOf<T> is Op<number> | Op<string, Denied>
    And the mapped types drop readonly modifiers of the input

  @types:ValuesOf @types:DepsOfAll
  Scenario: an empty tuple
    Then ValuesOf of the empty tuple is the empty tuple
    And DepsOfAll of the empty tuple is unknown

  @types:Clock @types:RunContext @D-11 @D-09
  Scenario: every context field is optional
    Then {} is assignable to RunContext
    And { signal, clock, random } with a Clock lacking monotonic is assignable
    And Clock.monotonic is optional while now and sleep are required
    And Clock.sleep takes (ms, options?: SleepOptions) with the signal inside the options (DL-25, V-01); a clock with the positional (ms, signal?) form is not assignable

  @types:RunContext @Q-API-core-02
  Scenario: RunContext is open to declaration merging
    Given an interface merge adding the field "span" to RunContext
    Then { span: 1 } is assignable to RunContext
    And the merged context still accepts {}
    # type-level only; the runtime part (unknown fields reach sub-ops) is in the op unit

  @types:OpContext @Q-API-core-07 @D-30
  Scenario: use only accepts ops whose failures and deps fit
    Given a body of an op declared with errors NotFound and deps { db: Db }
    Then use(subWithNotFound) compiles
    And use(subWithDenied) is a type error because Denied is not declared
    And use(subNeedingNet) is a type error because net is not in the deps
    And use(settledResult) with a plain Result object is a type error

  @types:OpContext @D-30
  Scenario: fail needs declared errors
    Given a body of op('types-196') with no type argument
    Then the type of its fail parameter's argument is never
    And a body with spec { errors: NotFound } accepts fail(new NotFound(...)) and rejects fail("text")

  @types:SleepOptions @Q-B-coreconc05-01
  Scenario: sleep options allow a null signal
    Then { signal: null } and { signal: someSignal } and {} are assignable to SleepOptions
    And { signal: undefined } is assignable

  @types:Scope @types:Task @types:SpawnOptions @D-38
  Scenario: scope handle and task shapes
    Then Task<number, NotFound>.done is Promise<Result<number, NotFound>>
    And Task.abort accepts an optional reason and returns void
    And Scope.size is a readonly number and Scope.signal is an AbortSignal
    And SpawnOptions has optional key (PropertyKey) and optional signal (AbortSignal)
    And Scope.abort resolves to Promise<void>

  @types:Resource @types:ResourceOptions @D-39
  Scenario: a resource is async-disposable
    Then Resource<number> has a readonly value of type number
    And Resource<number> is assignable to AsyncDisposable
    And ResourceOptions.releaseDeadline is an optional number

  @types:NamedError @types:NamedErrorConstructor @S-core-18
  Scenario: tagged constructor argument rules
    Given a class declared with NamedError("A")<{ n: number }>
    Then its constructor requires one argument of that fields type
    And a class declared with NamedError("B") and no type argument has a constructor with no required argument
    And an instance of A has a literal name "A", a name of type "A" and a readonly n

  @types:NamedError @S-core-18
  Scenario: fields are read-only at compile time
    Given an instance a of class A
    Then assigning a.n = 2 is a type error
    And assigning a.name = "x" is a type error

Unit tests are generated from this BDD description.
*/

/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-generated-empty-object-type, @typescript-eslint/require-await, @typescript-eslint/no-unused-vars, @typescript-eslint/no-meaningless-void-operator -- the spec states empty deps ({}) and async op bodies on purpose; values exist only for typeof */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from '@rstest/core';
import { op } from '../src/op.ts';
import { ok } from '../src/index.ts';
import { run } from '../src/run.ts';
import { NamedError } from '../src/named-error.ts';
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
} from './support/expect-type.ts';
import type { KeysOfUnion } from './support/expect-type.ts';

// RunContext is an interface, so a module can add fields to it (Q-API-core-02).
declare module '../src/types.ts' {
  interface RunContext {
    readonly span?: number;
  }
}

type Db = { query(sql: string): string };
type Net = { fetch(url: string): string };
type NotFound = NamedError<'NotFound'>;
type Denied = NamedError<'Denied'>;
type Offline = NamedError<'Offline'>;

const TYPES_SOURCE = readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8');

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
      void run(noDeps);
      void run(noDeps, {});
    });
    expect(await run(noDeps)).toEqual({ kind: 'ok', value: 1 });
  });

  it('[types:RunArgs] deps are required when the op needs some', async () => {
    const needsDb: Op<string, never, { db: Db }> = async (deps) => ok(deps.db.query('select 1'));
    const db: Db = { query: (sql) => sql };
    typeOnly(() => {
      expectEqual<RunArgs<{ db: Db }>, [deps: { db: Db }, ctx?: RunContext]>();
      // @ts-expect-error deps argument is required
      void run(needsDb);
      // @ts-expect-error "db" is missing
      void run(needsDb, {});
      const withExtra = { db, extra: 1 };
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
          // @ts-expect-error value belongs to kind "ok"
          void o.value;
          // @ts-expect-error defect belongs to kind "defect"
          void o.defect;
          // @ts-expect-error reason belongs to kind "aborted"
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
        // @ts-expect-error errors is readonly
        f.errors = [];
      });
    });
    expect(true).toBe(true);
  });

  it('[types:Result] Result uses kind and never _tag', () => {
    typeOnly(() => {
      expectEqual<'_tag' extends KeysOfUnion<Result<number, NotFound>> ? true : false, false>();
      typeOnly((o: Result<number, NotFound>) => {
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
      // @ts-expect-error random must be a function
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
      // @ts-expect-error span is a number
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
        // @ts-expect-error Denied is not declared
        await ctx.use(subDenied);
        // @ts-expect-error net is not in the deps
        await ctx.use(subNet);
        // @ts-expect-error a settled Result is not an op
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
          // @ts-expect-error only declared failures can be raised
          ctx.fail('text');
          return ctx.fail(notFound);
        }),
      );
      op('types-677')(async (ctx) => {
        // @ts-expect-error no errors declared
        return ctx.fail(new Error('x'));
      });
    });
    const built = op('built')(async () => 1);
    expect(typeof built).toBe('function');
  });

  it('[types:SleepOptions] sleep options allow a null signal', () => {
    const signal = new AbortController().signal;
    const a: SleepOptions = { signal: null };
    const b: SleepOptions = { signal };
    const c: SleepOptions = {};
    const d: SleepOptions = { signal: undefined };
    typeOnly(() => {
      expectEqual<SleepOptions['signal'], AbortSignal | null | undefined>();
      // @ts-expect-error a string is not a signal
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
        // @ts-expect-error size is readonly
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
        // @ts-expect-error value is readonly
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
      // @ts-expect-error fields are required
      void new A();
      // @ts-expect-error n must be a number
      void new A({ n: 'x' });
      void new B();
    });
    expect(new A({ n: 1 }).n).toBe(1);
  });

  it('[types:NamedError] fields are read-only at compile time', () => {
    class A extends NamedError('A')<{ n: number }> {}
    const a = new A({ n: 1 });
    typeOnly(() => {
      // @ts-expect-error n is readonly
      a.n = 2;
      // @ts-expect-error name is readonly
      a.name = 'x';
    });
    expect(a.name).toBe('A');
  });
});
