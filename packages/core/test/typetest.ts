/* rslint-disable @typescript-eslint/no-unnecessary-type-arguments, @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars, @typescript-eslint/require-await, @typescript-eslint/unbound-method, @typescript-eslint/no-unnecessary-type-parameters, @typescript-eslint/no-confusing-void-expression, @typescript-eslint/no-meaningless-void-operator, @typescript-eslint/no-unsafe-return -- compile-time fixture: nothing here runs, every line exists to be checked by the type checker */
/* eslint-disable @typescript-eslint/no-unsafe-class-instance-assignment -- compile-time fixture: nothing here runs, every line exists to be checked by the type checker */

import {
  DEFAULT_RELEASE_DEADLINE_MS,
  NamedError,
  airlock,
  all,
  allSettled,
  any,
  asResult,
  err,
  idempotent,
  map,
  mapError,
  ok,
  op,
  orElse,
  provide,
  race,
  recover,
  resource,
  run,
  settle,
  shield,
  tap,
  timeout,
} from '../src/index.ts';
import type {
  Airlock,
  AnyOp,
  Clock,
  Deps,
  ErrorOf,
  Op,
  Result,
  Resource,
  RunContext,
  SleepOptions,
  TimeoutLimitError,
  ValueOf,
} from '../src/index.ts';

type Equal<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(
  value: Actual & (Equal<Actual, Expected> extends true ? unknown : never),
) => void;

type User = { id: string; admin: boolean };
type Db = {
  query(sql: string, args: unknown[], o: { signal: AbortSignal }): Promise<User[]>;
};
type Cache = { get(key: string): string | undefined };

class NotFound extends NamedError('NotFound')<{ id: string }> {}
class DbError extends NamedError('DbError')<{ cause: unknown }> {}
class Forbidden extends NamedError('Forbidden') {}

const loadUser = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('loadUser')(
    async ({ deps, signal, fail }) => {
      const rows = await deps.db
        .query('select * from users where id=$1', [id], { signal })
        // oxlint-disable-next-line @better-effect/kernel-boundary -- the test reads the settled promise by hand
        .catch((cause: unknown) => fail(new DbError({ cause })));
      const first = rows[0];
      if (first === undefined) return fail(new NotFound({ id }));
      return first;
    },
  );

const adminPage = (id: string) =>
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>('adminPage')(
    async ({ use, fail, now }) => {
      const user = await use(loadUser(id));
      if (!user.admin) return fail(new Forbidden());
      return { user, at: now() };
    },
  );

type Conn = { query(sql: string): Promise<unknown>; close(): Promise<void> };
declare const dial: (url: string, o: { signal: AbortSignal }) => Promise<Conn>;
declare const db: Db;
declare const cache: Cache;

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario tagged
{
  const e = new NotFound({ id: '42' });
  expectType<'NotFound'>()(e.name);
  expectType<'NotFound'>()(e.name);
  expectType<string>()(e.id);
  const asError: Error = e;
  void asError;
  new Forbidden();
  // @ts-expect-error -- fields are required when the class declares them
  new NotFound();
  // @ts-expect-error -- wrong field type
  new NotFound({ id: 42 });
  // @ts-expect-error -- fields are read-only
  e.id = '43';
  // @ts-expect-error -- tags tell classes apart even when fields match
  const wrong: Forbidden = new (class Other extends NamedError('Other') {})();
  void wrong;
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario op-shape
{
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(loadUser('1'));
  expectType<Op<{ user: User; at: number }, NotFound | DbError | Forbidden, { db: Db }>>()(
    adminPage('1'),
  );
  type V = ValueOf<ReturnType<typeof loadUser>>;
  type E = ErrorOf<ReturnType<typeof loadUser>>;
  type R = Deps<ReturnType<typeof loadUser>>;
  expectType<User>()(null as unknown as V);
  expectType<NotFound | DbError>()(null as unknown as E);
  expectType<{ db: Db }>()(null as unknown as R);

  const plain = op('plain')(async ({ now }) => now());
  expectType<Op<number, never, {}>>()(plain);

  const byHand: Op<number, never, {}> = async () => ({ kind: 'ok', value: 1 });
  void byHand;

  const p1: Promise<Result<User, NotFound | DbError>> = loadUser('1')({ db });
  // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
  const p2 = loadUser('1')({ db }, { signal: new AbortController().signal });
  // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
  void p1;
  // rslint-disable-next-line @typescript-eslint/no-floating-promises -- the promise is left pending on purpose
  void p2;
  /* rslint-disable @typescript-eslint/no-floating-promises -- the promise is left pending on purpose */
  /* oxlint-disable @better-effect/kernel-boundary -- the test cancels the run from outside */
  // @ts-expect-error -- the old call shape (an AbortSignal as the second argument) is gone
  void loadUser('1')({ db }, new AbortController().signal);
  /* rslint-enable @typescript-eslint/no-floating-promises */
  /* oxlint-enable @better-effect/kernel-boundary */
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario fail-use
{
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound }>('typetest-136')(async ({ fail }) => {
    // @ts-expect-error -- Forbidden is not in the declared errors
    return fail(new Forbidden());
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op('typetest-140')(async ({ fail }) => {
    // @ts-expect-error -- nothing is assignable to never
    return fail(new NotFound({ id: '1' }));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound; deps: { db: Db } }>('typetest-144')(async ({ use }) => {
    // @ts-expect-error -- loadUser can fail with DbError, which is not declared here
    return use(loadUser('1'));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: Db } }>('typetest-148')(async ({ use }) => {
    // @ts-expect-error -- NotFound and DbError are not declared
    return use(loadUser('1'));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>('typetest-152')(
    async ({ use }) => {
      const u = await use(loadUser('1'));
      expectType<User>()(u);
      return u;
    },
  );
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario deps
{
  const needsCache = op<{ deps: { cache: Cache } }>('needsCache')(async ({ deps }) =>
    deps.cache.get('k'),
  );
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound | DbError }>('typetest-162')(async ({ use }) => {
    // @ts-expect-error -- db is missing from the parent's deps
    return use(loadUser('1'));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: Db } }>('typetest-166')(async ({ use }) => {
    // @ts-expect-error -- cache is missing from the parent's deps
    return use(needsCache);
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: Db; cache: Cache } }>('typetest-170')(async ({ use }) => use(needsCache));
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: Db } }>('typetest-171')(async ({ deps }) => {
    // @ts-expect-error -- cache was not declared
    return deps.cache;
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: string } }>('typetest-175')(async ({ use }) => {
    // @ts-expect-error -- db has the wrong type for the sub-op
    return use(loadUser('1'));
  });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario run
async function running() {
  // oxlint-disable-next-line @better-effect/kernel-boundary -- the test cancels the run from outside
  const signal = new AbortController().signal;
  expectType<Promise<Result<{ user: User; at: number }, NotFound | DbError | Forbidden>>>()(
    run(adminPage('42'), { db }, { signal }),
  );
  const o = await run(adminPage('42'), { db }, { signal });
  // oxlint-disable-next-line @better-effect/no-nonexhaustive-switch -- the switch covers one kind on purpose
  switch (o.kind) {
    case 'ok':
      expectType<{ user: User; at: number }>()(o.value);
      break;
    case 'failure':
      expectType<NotFound | DbError | Forbidden>()(o.error);
      break;
    case 'defect':
      expectType<unknown>()(o.defect);
      break;
    case 'aborted':
      expectType<unknown>()(o.reason);
      break;
  }

  // @ts-expect-error -- deps are required when the op declares some
  await run(adminPage('42'));
  // @ts-expect-error -- a required dep is missing
  await run(adminPage('42'), {});
  // @ts-expect-error -- a dep has the wrong type
  await run(adminPage('42'), { db: 'postgres://' });
  // @ts-expect-error -- unknown context field
  await run(adminPage('42'), { db }, { clok: { now: () => 0, sleep: () => Promise.resolve() } });

  const n = await run(op('typetest-212')(async () => 1));
  expectType<Result<number, never>>()(n);
  await run(
    op('typetest-215')(async () => 1),
    {},
    { random: () => 0.5 },
  );

  const wide = { db, cache };
  await run(adminPage('42'), wide);

  const clock: Clock = {
    now: () => 0,
    sleep: () => Promise.resolve(),
    monotonic: () => 0,
  };
  const ctx: RunContext = { clock, random: () => 0.25 };
  await run(adminPage('42'), { db }, ctx);
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario removed-runners
// @ts-expect-error -- runOrThrow is not exported any more
import type { runOrThrow } from '../src/index.ts';
// @ts-expect-error -- OpFailure is not exported any more
import type { OpFailure } from '../src/index.ts';
// @ts-expect-error -- fromPromise is replaced by airlock
import type { fromPromise } from '../src/index.ts';
// @ts-expect-error -- Outcome is gone, Result is the one result type
import type { Outcome } from '../src/index.ts';
{
  const present: typeof airlock = airlock;
  void present;
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario switch-exhaustive
async function exhaustive(target: Op<number, NotFound, {}>) {
  const o = await run(target);
  // oxlint-disable-next-line @better-effect/no-nonexhaustive-switch -- the switch covers one kind on purpose
  switch (o.kind) {
    case 'ok':
      return o.value;
    case 'failure':
      expectType<NotFound>()(o.error);
      expectType<readonly unknown[] | undefined>()(o.errors);
      return 0;
    case 'defect':
      expectType<unknown>()(o.defect);
      return 1;
    case 'aborted':
      expectType<unknown>()(o.reason);
      return 2;
    default: {
      const unreachable: never = o;
      return unreachable;
    }
  }
}
async function missingCase(target: Op<number, NotFound, {}>) {
  const o = await run(target);
  // oxlint-disable-next-line @better-effect/no-nonexhaustive-switch -- the switch covers one kind on purpose
  switch (o.kind) {
    case 'ok':
      return o.value;
    case 'failure':
      return 0;
    case 'defect':
      return 1;
    default: {
      // @ts-expect-error -- the aborted kind is not handled
      const unreachable: never = o;
      return unreachable;
    }
  }
}
async function earlyRead(target: Op<number, NotFound, {}>) {
  const o = await run(target);
  // @ts-expect-error -- the ok and aborted kinds have no error field
  void o.error;
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario clock-sleep
{
  const good: Clock = {
    now: () => 0,
    sleep: (_ms, options) => {
      expectType<SleepOptions | undefined>()(options);
      return Promise.resolve();
    },
  };
  void good;
  const old: Clock = {
    now: () => 0,
    // @ts-expect-error -- the second parameter is an options object, not an AbortSignal
    sleep: (_ms: number, signal?: AbortSignal) => Promise.resolve(),
  };
  void old;
  const so: SleepOptions = {};
  expectType<AbortSignal | null | undefined>()(so.signal);
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario result
{
  const a = ok(42);
  const b = err('boom');
  expectType<{ readonly kind: 'ok'; readonly value: number }>()(a);
  expectType<{
    readonly kind: 'failure';
    readonly error: string;
    readonly errors?: readonly unknown[];
  }>()(b);
  const r: Result<number, string> = Math.random() > 0.5 ? a : b;
  if (r.kind === 'ok') expectType<number>()(r.value);
  else expectType<string>()(r.error);
  // @ts-expect-error -- value does not exist before narrowing
  void r.value;
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario recover
{
  const page = recover(adminPage('42'), { Forbidden: () => '/login' as const });
  expectType<Op<{ user: User; at: number } | '/login', NotFound | DbError, { db: Db }>>()(page);

  const total = recover(adminPage('42'), {
    Forbidden: () => 1,
    NotFound: (e) => e.id,
    DbError: () => 2,
  });
  expectType<Op<{ user: User; at: number } | number | string, never, { db: Db }>>()(total);

  recover(adminPage('42'), { NotFound: (e) => expectType<NotFound>()(e) });

  const fallback = op<{ errors: Forbidden; deps: { cache: Cache } }>('fallback')(
    async () => 'cached',
  );
  const viaOp = recover(loadUser('1'), { NotFound: () => fallback });
  expectType<Op<User | string, DbError | Forbidden, { db: Db } & { cache: Cache }>>()(viaOp);

  const safe = orElse(loadUser('1'), () => undefined);
  expectType<Op<User | undefined, never, { db: Db }>>()(safe);

  expectType<Op<string, NotFound | DbError, { db: Db }>>()(map(loadUser('1'), (u) => u.id));
  expectType<Op<User, 'NotFound' | 'DbError', { db: Db }>>()(
    mapError(loadUser('1'), (e) => e.name),
  );
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(tap(loadUser('1'), () => undefined));

  // @ts-expect-error -- Missing is not a tag this op can fail with
  recover(adminPage('42'), { Missing: () => 0 });
  // @ts-expect-error -- TimeoutLimitError cannot occur in adminPage
  recover(adminPage('42'), { Forbidden: () => 0, TimeoutLimitError: () => 0 });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: Db } }>('typetest-354')(async ({ use }) => {
    // @ts-expect-error -- DbError is still possible after handling two tags
    return use(recover(adminPage('42'), { Forbidden: () => 1, NotFound: () => 2 }));
  });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario provide
async function providing() {
  const needsBoth = op<{ deps: { db: Db; cache: Cache } }>('needsBoth')(async () => 1);
  const needsCacheOnly = provide(needsBoth, { db });
  expectType<Op<number, never, Omit<{ db: Db; cache: Cache }, 'db'>>>()(needsCacheOnly);
  await run(needsCacheOnly, { cache });
  // @ts-expect-error -- cache is still required
  await run(needsCacheOnly, {});
  // @ts-expect-error -- cache is still required
  await run(needsCacheOnly);
  await run(provide(needsBoth, { db, cache }));
  // @ts-expect-error -- wrong type for a provided dep
  provide(needsBoth, { db: 1 });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario settle
async function observing() {
  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(settle(loadUser('1')));
  const body = op<{ deps: { db: Db } }>('body')(async ({ use }) => {
    const o = await use(settle(loadUser('1')));
    switch (o.kind) {
      case 'ok':
        return o.value.id;
      case 'failure':
        return o.error.name;
      case 'defect':
        return String(o.defect);
      case 'aborted':
        return String(o.reason);
      default:
        return o satisfies never;
    }
  });
  expectType<Op<string, never, { db: Db }>>()(body);

  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(asResult(loadUser('1')));
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(shield(loadUser('1')));

  const outcome = await run(settle(loadUser('1')), { db });
  // @ts-expect-error -- value exists only on kind ok
  void outcome.value;
  // @ts-expect-error -- settle returns an op, not a promise
  await settle(loadUser('1')).kind;
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: Forbidden; deps: { db: Db } }>('typetest-403')(async ({ use, fail }) => {
    const res = await use(asResult(loadUser('1')));
    if (res.kind !== 'ok') return fail(new Forbidden());
    // @ts-expect-error -- use takes an op, never a Result
    await use(res);
    return res.value;
  });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario collections
{
  const one = op('one')(async () => 1);
  const two = op<{ errors: NotFound }>('two')(async () => '2');
  const three = op<{ deps: { cache: Cache } }>('three')(async () => true);

  expectType<Op<[number, string, boolean], NotFound, { cache: Cache }>>()(all([one, two, three]));
  expectType<Op<{ a: number; b: string; c: boolean }, NotFound, { cache: Cache }>>()(
    all({ a: one, b: two, c: three }, { concurrency: 2 }),
  );
  expectType<Op<User[], NotFound | DbError, { db: Db }>>()(
    all(
      ['1', '2'].map((id) => loadUser(id)),
      { concurrency: 'unbounded' },
    ),
  );
  expectType<Op<number[], never, {}>>()(all(new Set([one, one])));
  expectType<Op<[Result<number, never>, Result<string, NotFound>], never, {}>>()(
    allSettled([one, two]),
  );
  expectType<Op<{ a: Result<number, never>; b: Result<string, NotFound> }, never, {}>>()(
    allSettled({ a: one, b: two }),
  );
  expectType<Op<number | string, NotFound, {}>>()(race([one, two]));
  expectType<Op<number | string | boolean, NotFound, { cache: Cache }>>()(any([one, two, three]));

  // @ts-expect-error -- concurrency is a number or unbounded
  all([one], { concurrency: 'sequential' });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op('typetest-440')(async ({ use }) => {
    // @ts-expect-error -- three needs cache
    return use(all([one, three]));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op('typetest-444')(async ({ use }) => {
    // @ts-expect-error -- two can fail with NotFound
    return use(all([one, two]));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op('typetest-448')(async ({ use }) => use(allSettled([one, two])));
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario timeout
{
  const bare = timeout(loadUser('1'), 5000);
  expectType<Op<User, NotFound | DbError | TimeoutLimitError, { db: Db }>>()(bare);
  const withFallback = timeout(loadUser('1'), 5000, {
    orElse: () => undefined,
  });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(withFallback);
  const handled = recover(bare, {
    TimeoutLimitError: (e) => {
      expectType<number>()(e.ms);
      return undefined;
    },
  });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(handled);

  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('typetest-465')(async ({ use }) => {
    // @ts-expect-error -- a bare timeout adds TimeoutLimitError, which the parent does not declare
    return use(timeout(loadUser('1'), 5000));
  });
  // @ts-expect-error -- durations are millisecond numbers only
  timeout(loadUser('1'), '5 seconds');
  // @ts-expect-error -- the fallback lives in the trailing options object
  timeout(loadUser('1'), 5000, () => undefined);
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario resource-airlock
{
  class ConnectFailed extends NamedError('ConnectFailed')<{ cause: unknown }> {}
  // oxlint-disable-next-line @better-effect/airlock-at-edges -- compile-time fixture: the airlock is built to be checked by the type checker
  const connect = airlock({
    classify: (cause) => new ConnectFailed({ cause }),
  })((signal) => dial('db://', { signal }));
  expectType<Op<Conn, ConnectFailed, {}>>()(connect);

  const conn = resource(connect, (c) => c.close(), {
    releaseDeadline: DEFAULT_RELEASE_DEADLINE_MS,
  });
  expectType<Op<Resource<Conn>, ConnectFailed, {}>>()(conn);

  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: ConnectFailed }>('typetest-488')(async ({ use }) => {
    await using db2 = await use(conn);
    expectType<Conn>()(db2.value);
    return await db2.value.query('select 1');
  });
  const lease = null as unknown as Resource<Conn>;
  const disposable: AsyncDisposable = lease;
  void disposable;

  /* oxlint-disable @better-effect/airlock-at-edges -- compile-time fixture: the airlock is built to be checked by the type checker */
  // @ts-expect-error -- the classifier is required
  airlock((signal: AbortSignal) => dial('db://', { signal }));
  /* oxlint-enable @better-effect/airlock-at-edges */
  /* eslint-disable @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run */
  // @ts-expect-error -- release receives the value only
  resource(connect, (c: Conn, outcome: Result<unknown, unknown>) => c.close());
  /* eslint-enable @better-effect/no-floating-op */
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: ConnectFailed }>('typetest-501')(async ({ use }) => {
    // @ts-expect-error -- an async disposable needs await using
    using db2 = await use(conn);
    return db2;
  });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario airlock-union
{
  class ConnectionLost extends NamedError('ConnectionLost')<{
    cause: unknown;
  }> {}
  class QueryFailed extends NamedError('QueryFailed')<{ cause: unknown }> {}
  class Unrelated extends NamedError('Unrelated') {}
  type PgError = ConnectionLost | QueryFailed;

  // oxlint-disable-next-line @better-effect/airlock-at-edges -- compile-time fixture: the airlock is built to be checked by the type checker
  const pg: Airlock<PgError> = airlock({
    classify: (thrown) => new QueryFailed({ cause: thrown }),
  });
  // oxlint-disable-next-line @better-effect/airlock-at-edges -- compile-time fixture: the airlock is built to be checked by the type checker
  const both: Airlock<PgError> = airlock({
    classify: (thrown): ConnectionLost | QueryFailed =>
      thrown instanceof Error
        ? new ConnectionLost({ cause: thrown })
        : new QueryFailed({ cause: thrown }),
  });
  void both;
  /* oxlint-disable @better-effect/airlock-at-edges -- compile-time fixture: the airlock is built to be checked by the type checker */
  // @ts-expect-error -- Unrelated is outside the declared union
  const bad: Airlock<PgError> = airlock({
    classify: (thrown) =>
      thrown === undefined ? new Unrelated() : new QueryFailed({ cause: thrown }),
  });
  /* oxlint-enable @better-effect/airlock-at-edges */
  void bad;
  expectType<Op<number, PgError, {}>>()(pg(() => 1));
  expectType<Op<number, PgError, {}>>()(pg(() => Promise.resolve(1)));
  // oxlint-disable-next-line @better-effect/airlock-at-edges -- compile-time fixture: the airlock is built to be checked by the type checker
  const inferred = airlock({
    classify: (thrown) =>
      thrown instanceof Error
        ? new ConnectionLost({ cause: thrown })
        : new QueryFailed({ cause: thrown }),
  });
  expectType<Airlock<ConnectionLost | QueryFailed>>()(inferred);
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario nesting
{
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('typetest-544')(async ({ use }) => {
    const a = await use(
      recover(timeout(loadUser('1'), 2000), { TimeoutLimitError: () => undefined }),
    );
    expectType<User | undefined>()(a);
    const b = await use(timeout(loadUser('1'), 2000, { orElse: () => 1 }));
    expectType<User | number>()(b);
    const c = await use(map(all([loadUser('1'), loadUser('2')]), ([x, y]) => x.id + y.id));
    expectType<string>()(c);
    const d = await use(
      recover(race([loadUser('1'), timeout(loadUser('2'), 1)]), {
        TimeoutLimitError: (e) => e.ms,
      }),
    );
    expectType<User | number>()(d);
    const f = await use(orElse(asResult(loadUser('1')), () => 1));
    expectType<Result<User, NotFound | DbError> | number>()(f);
    const g = await use(shield(tap(provide(loadUser('1'), {}), () => undefined)));
    expectType<User>()(g);
    const i = await use(orElse(loadUser('1'), async () => 'later'));
    expectType<User | string>()(i);
    const h = await use(
      orElse(loadUser('1'), (cause) => {
        // oxlint-disable-next-line @better-effect/kernel-boundary -- the scenario throws a raw value on purpose
        throw new Error('bug', { cause });
      }),
    );
    expectType<User>()(h);
    const cached = op<{ deps: { cache: Cache } }>('cached')(async () => 'cached');
    // @ts-expect-error -- the fallback op needs cache, which this parent does not declare
    await use(orElse(loadUser('1'), (e) => (e.name === 'NotFound' ? cached : 0)));
    return 1;
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ deps: { db: Db } }>('typetest-572')(async ({ use }) => {
    const e = await use(settle(timeout(loadUser('1'), 1)));
    expectType<Result<User, NotFound | DbError | TimeoutLimitError>>()(e);
    return 1;
  });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario recover-exact
{
  const partial = recover(adminPage('42'), { Forbidden: () => 0 });
  expectType<Op<{ user: User; at: number } | number, NotFound | DbError, { db: Db }>>()(partial);
  const everything = recover(adminPage('42'), {
    NotFound: () => 0,
    DbError: () => 0,
    Forbidden: () => 0,
  });
  expectType<Op<{ user: User; at: number } | number, never, { db: Db }>>()(everything);
  // @ts-expect-error -- Missing is not a tag of the failures
  recover(adminPage('42'), { Missing: () => 0 });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario timeout-failures
{
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('typetest-595')(async ({ use }) => {
    // @ts-expect-error -- TimeoutLimitError is not declared by the parent
    return use(timeout(loadUser('1'), 5000));
  });
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op<{ errors: NotFound | DbError; deps: { db: Db } }>('typetest-599')(async ({ use }) => {
    const v = await use(timeout(loadUser('1'), 5000, { orElse: () => undefined }));
    expectType<User | undefined>()(v);
    return v;
  });
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario any-op
{
  expectType<AnyOp>()(null as unknown as Op<unknown, unknown, never>);
  type V = ValueOf<AnyOp>;
  type E = ErrorOf<AnyOp>;
  type R = Deps<AnyOp>;
  // rslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- V is unknown on purpose
  expectType<unknown>()(null as unknown as V);
  // rslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- E is unknown on purpose
  expectType<unknown>()(null as unknown as E);
  expectType<never>()(null as unknown as R);
  const members: AnyOp[] = [
    loadUser('1'),
    adminPage('1'),
    op('typetest-620')(async () => 1),
    timeout(loadUser('1'), 1),
    settle(loadUser('1')),
  ];
  void members;
}

// oxlint-disable-next-line @better-effect/no-comments -- the marker is read by typetest.spec.ts to find the scenario region
// @scenario interop
{
  const byHand = (_deps: {}, _ctx?: RunContext): Promise<Result<number, never>> =>
    Promise.resolve(ok(1));
  const asOp: Op<number, never, {}> = byHand;
  void asOp;
  all([byHand, byHand]);
  race([byHand, byHand]);
  timeout(byHand, 1);
  // eslint-disable-next-line @better-effect/no-floating-op -- compile-time fixture: the op is built to be checked by the type checker and never run
  op('typetest-636')(async ({ use }) => use(byHand));
  expectType<true>()(idempotent(byHand).idempotent);
}

void running;
void exhaustive;
void missingCase;
void earlyRead;
void providing;
void observing;
