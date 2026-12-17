/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars, @typescript-eslint/no-meaningless-void-operator, @typescript-eslint/require-await -- the spec states empty deps and async op bodies on purpose; values exist only for typeof */
import { describe, expect, it } from '@rstest/core';
import { op } from '../../kernel/src/op.ts';
import { NamedError } from '../../kernel/src/named-error.ts';
import { abortController } from '../../kernel/test/support/abort-controller.ts';
import type {
  Clock,
  Op,
  OpContext,
  Resource,
  ResourceOptions,
  Result,
  RunOptions as MergedRunOptions,
  Scope,
  SleepOptions,
  SpawnOptions,
  Task,
} from '../src/index.ts';
import { expectAssignable, expectEqual, typeOnly } from '../../kernel/test/support/expect-type.ts';

declare module '../../kernel/src/types.ts' {
  interface RunOptions {
    readonly span?: number;
  }
}

interface Db {
  query: (sql: string) => string;
}
interface Net {
  fetch: (url: string) => string;
}
type NotFound = NamedError<'NotFound'>;
type Denied = NamedError<'Denied'>;

describe('core/types', () => {
  it('[types:Clock] every context field is optional', () => {
    const clock: Clock = { now: () => 0, sleep: async () => {} };
    const ctx: MergedRunOptions = {
      signal: abortController().signal,
      clock,
      random: () => 0.5,
    };
    typeOnly(() => {
      const empty: MergedRunOptions = {};
      void empty;
      expectEqual<{} extends Pick<Clock, 'monotonic'> ? true : false, true>();
      expectEqual<{} extends Pick<Clock, 'now'> ? true : false, false>();
      expectEqual<{} extends Pick<Clock, 'sleep'> ? true : false, false>();
      expectEqual<
        {} extends Pick<MergedRunOptions, 'signal' | 'clock' | 'random'> ? true : false,
        true
      >();
      // @ts-expect-error -- random must be a function
      const bad: MergedRunOptions = { random: 4 };
      void bad;
    });
    expect(Object.keys(ctx)).toStrictEqual(['signal', 'clock', 'random']);
  });

  it('[types:RunOptions] RunOptions is open to declaration merging', () => {
    typeOnly(() => {
      const spanned: MergedRunOptions = { span: 1 };
      const still: MergedRunOptions = {};
      void spanned;
      void still;
      expectEqual<MergedRunOptions['span'], number | undefined>();
      expectEqual<MergedRunOptions['signal'], AbortSignal | undefined>();
      // @ts-expect-error -- span is a number
      const bad: MergedRunOptions = { span: 'x' };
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
      typeOnly(() => [
        op('types-677')(async (ctx) => {
          // @ts-expect-error -- no errors declared
          return ctx.fail(new Error('x'));
        }),
      ]);
    });
    const built = op('built')(async () => 1);
    expect(typeof built).toBe('function');
  });

  it('[types:SleepOptions] sleep options allow a null signal', () => {
    const signal = abortController().signal;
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
    expect([a, b, c, d]).toHaveLength(4);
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
