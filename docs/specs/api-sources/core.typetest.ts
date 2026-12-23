// Type-level fixtures for @better-effect/core (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs.

import { NamedError, TimeoutLimitError, AbandonedWork, DEFAULT_RELEASE_DEADLINE_MS, AIRLOCK_RETRY_TIMES, AIRLOCK_RETRY_BASE_MS, AIRLOCK_RETRY_FACTOR, AIRLOCK_RETRY_MAX_DELAY_MS, op, run, unwrap, idempotent, airlock, ok, err, map, mapError, tap, orElse, recover, provide, settle, shield, scope, all, allSettled, race, any, timeout, resource, unreachable } from "./core.js";
import type { Op, Result, Ok, Err, Deps, ValueOf, ErrorOf, Resource, Task, Clock, RunOptions, Idempotent, AirlockRetry } from "./core.js";

// ── helpers ──────────────────────────────────────────────────────────────────
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

// ── fixtures (G2 §4.2 code shape) ────────────────────────────────────────────
type User = { id: string; admin: boolean };
type Db = { query(sql: string, args: unknown[], o: { signal: AbortSignal }): Promise<User[]> };
type Cache = { get(key: string): string | undefined };

class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}
class Forbidden extends NamedError("Forbidden") {}

const loadUser = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>("loadUser")(async ({ deps, signal, fail }) => {
    const rows = await deps.db
      .query("select * from users where id=$1", [id], { signal })
      .catch((cause) => fail(new DbError({ cause })));
    if (rows.length === 0) return fail(new NotFound({ id }));
    return rows[0] as User;
  });

const adminPage = (id: string) =>
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>("adminPage")(async ({ use, fail, now }) => {
    const user = await use(loadUser(id)); // E and R subsets checked
    if (!user.admin) return fail(new Forbidden());
    return { user, at: now() };
  });

type Conn = { query(sql: string): Promise<unknown>; close(): Promise<void> };
declare const dial: (url: string, o: { signal: AbortSignal }) => Promise<Conn>;
declare const db: Db;
const returns = <A>(value: A): Op<A> => op("returns")(async () => value);
declare const cache: Cache;

// ── 1. NamedError ────────────────────────────────────────────────────────────────
{
  const e = new NotFound({ id: "42" });
  expectType<"NotFound">()(e.name);
  expectType<"NotFound">()(e.name);
  expectType<string>()(e.id);
  const asError: Error = e;
  void asError;
  new Forbidden(); // no fields: no argument
  // @ts-expect-error fields are required when the class declares them
  new NotFound();
  // @ts-expect-error wrong field type
  new NotFound({ id: 42 });
  // @ts-expect-error fields are read-only
  e.id = "43";
  // @ts-expect-error tags tell classes apart even when fields match
  const wrong: Forbidden = new (class Other extends NamedError("Other") {})();
  void wrong;
}

// ── 2. Op shape and inference ────────────────────────────────────────────────
{
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(loadUser("1"));
  expectType<Op<{ user: User; at: number }, NotFound | DbError | Forbidden, { db: Db }>>()(adminPage("1"));
  type V = ValueOf<ReturnType<typeof loadUser>>;
  type E = ErrorOf<ReturnType<typeof loadUser>>;
  type R = Deps<ReturnType<typeof loadUser>>;
  expectType<User>()(null as unknown as V);
  expectType<NotFound | DbError>()(null as unknown as E);
  expectType<{ db: Db }>()(null as unknown as R);

  // op() with no type argument: no failures, no deps (D-36)
  const plain = op("plain")(async ({ now }) => now());
  expectType<Op<number, never, {}>>()(plain);

  // an op is a plain function: a hand-written one is an Op too (no brand, D-36)
  const byHand: Op<number, never, {}> = async () => ({ kind: "ok", value: 1 });
  void byHand;

  // direct call: one options object (D-36, DL-136)
  const p1: Promise<Result<User, NotFound | DbError>> = loadUser("1")({ deps: { db } });
  const p2 = loadUser("1")({ deps: { db }, signal: new AbortController().signal });
  void p1; void p2;
  // @ts-expect-error the old `(deps, signal)` call shape is gone: a call takes one options object
  void loadUser("1")({ deps: { db } }, new AbortController().signal);
}

// ── 3. Declared errors are checked (DL-02, prototype) ────────────────────────
{
  // fail() with an undeclared error
  op<{ errors: NotFound }>("p2")(async ({ fail }) => {
    // @ts-expect-error Forbidden is not in the declared errors
    return fail(new Forbidden());
  });

  // fail() is not callable when no errors are declared
  op("p2")(async ({ fail }) => {
    // @ts-expect-error nothing is assignable to never
    return fail(new NotFound({ id: "1" }));
  });

  // use() of a sub-op whose errors are not a subset of the declared errors
  op<{ errors: NotFound; deps: { db: Db } }>("step")(async ({ use }) => {
    // @ts-expect-error loadUser can fail with DbError, which is not declared here
    return use(loadUser("1"));
  });

  // use() of a failing sub-op from an op that declares no errors
  op<{ deps: { db: Db } }>("step")(async ({ use }) => {
    // @ts-expect-error NotFound | DbError are not declared
    return use(loadUser("1"));
  });

  // a subset is fine, and the value type flows
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>("step")(async ({ use }) => {
    const u = await use(loadUser("1"));
    expectType<User>()(u);
    return u;
  });
}

// ── 4. Declared deps are checked (DL-02, prototype) ──────────────────────────
{
  const needsCache = op<{ deps: { cache: Cache } }>("needsCache")(async ({ deps }) => deps.cache.get("k"));

  // use() of a sub-op that needs a dep the parent does not declare
  op<{ errors: NotFound | DbError }>("needsCache")(async ({ use }) => {
    // @ts-expect-error db is missing from the parent's deps
    return use(loadUser("1"));
  });
  op<{ deps: { db: Db } }>("needsCache")(async ({ use }) => {
    // @ts-expect-error cache is missing from the parent's deps
    return use(needsCache);
  });

  // a superset of deps is fine
  op<{ deps: { db: Db; cache: Cache } }>("needsCache")(async ({ use }) => use(needsCache));

  // deps in the body are exactly the declared ones
  op<{ deps: { db: Db } }>("needsCache")(async ({ deps }) => {
    // @ts-expect-error cache was not declared
    return deps.cache;
  });

  // a dep of the wrong type
  op<{ deps: { db: string } }>("step")(async ({ use }) => {
    // @ts-expect-error db has the wrong type for the sub-op
    return use(loadUser("1"));
  });
}

// ── 5. run: the only runner; never rejects; four kinds (DL-27) ───────────────
async function running() {
  const r = await run(adminPage("42"), { db }, { signal: new AbortController().signal });
  expectType<Result<{ user: User; at: number }, NotFound | DbError | Forbidden>>()(r);
  switch (r.kind) {
    case "ok": expectType<{ user: User; at: number }>()(r.value); break;
    case "failure": expectType<NotFound | DbError | Forbidden>()(r.error); break;
    case "defect": expectType<unknown>()(r.defect); break; // the original thrown object
    case "aborted": expectType<unknown>()(r.reason); break;
    default: r satisfies never;
  }
  // @ts-expect-error the two-shape result is gone (DL-62): there is no `ok` field, only `kind`
  void r.ok;
  // @ts-expect-error `value` exists only on kind 'ok'
  void r.value;

  // @ts-expect-error deps are required when the op declares some
  await run(adminPage("42"));
  // @ts-expect-error a required dep is missing
  await run(adminPage("42"), {});
  // @ts-expect-error a dep has the wrong type
  await run(adminPage("42"), { db: "postgres://" });

  // deps may be omitted when none are required (D-36)
  const n = await run(op("n")(async () => 1));
  expectType<Result<number, never>>()(n);
  await run(op("n")(async () => 1), {}, { random: () => 0.5 });

  // extra keys are accepted through a variable (structural typing, D-36)
  const wide = { db, cache };
  await run(adminPage("42"), wide);

  // the edge spelling of "value or stop" (DL-27): check the kind
  const v = await run(adminPage("42"), { db });
  if (v.kind !== "ok") return;
  expectType<{ user: User; at: number }>()(v.value);
  // unwrap (DL-62): value or throw, for an edge that has to reject
  expectType<{ user: User; at: number }>()(unwrap(await run(adminPage("42"), { db })));
  expectType<number>()(unwrap(ok(1)));
  // @ts-expect-error unwrap takes a result, not an op: run it first
  unwrap(adminPage("42"));
  // @ts-expect-error unwrap takes a result, not a promise of one: await it first
  unwrap(run(adminPage("42"), { db }));
  // the secondary endings are `errors` (DL-46)
  const w = await run(adminPage("42"), { db });
  if (w.kind !== "ok") expectType<readonly unknown[] | undefined>()(w.errors);
  // @ts-expect-error the list is `errors`; the earlier field name is gone (DL-46)
  if (w.kind !== "ok") void w.suppressed;

  // clock and random overrides
  const clock: Clock = { now: () => 0, sleep: async () => {}, monotonic: () => 0 };
  const ctx: RunOptions = { clock, random: () => 0.25 };
  await run(adminPage("42"), { db }, ctx);
  // @ts-expect-error unknown context field
  await run(adminPage("42"), { db }, { clok: clock });
}

// ── 6. Result ────────────────────────────────────────────────────────────────
{
  const a = ok(42);
  const b = err("boom");
  expectType<Ok<number>>()(a);
  expectType<Err<string>>()(b);
  expectType<"ok">()(a.kind);
  expectType<"failure">()(b.kind);
  const r = (Math.random() > 0.5 ? a : b) as Result<number, string>;
  if (r.kind === "ok") expectType<number>()(r.value);
  if (r.kind === "failure") expectType<string>()(r.error);
  // one result type, four kinds (DL-62): a switch over `kind` is exhaustive
  switch (r.kind) { case "ok": case "failure": case "defect": case "aborted": break; default: r satisfies never; }
  // @ts-expect-error `error` exists only on kind 'failure' (a result that is not ok may be a defect or aborted)
  if (r.kind !== "ok") void r.error;
  // @ts-expect-error `value` does not exist before narrowing
  void r.value;
}

// ── 7. recover / orElse / map / mapError / tap ───────────────────────────────
{
  const page = recover(adminPage("42"), { Forbidden: () => "/login" as const });
  // the handled tag is removed from E (G2 §4.2)
  expectType<Op<{ user: User; at: number } | "/login", NotFound | DbError, { db: Db }>>()(page);

  // exhaustive: E becomes never
  const total = recover(adminPage("42"), { Forbidden: () => 1, NotFound: (e) => e.id, DbError: () => 2 });
  expectType<Op<{ user: User; at: number } | number | string, never, { db: Db }>>()(total);

  // the handler receives the failure narrowed to its tag
  recover(adminPage("42"), { NotFound: (e) => expectType<NotFound>()(e) });

  // @ts-expect-error `Missing` is not a tag this op can fail with
  recover(adminPage("42"), { Missing: () => 0 });
  // @ts-expect-error TimeoutLimitError is not among the failures of adminPage
  recover(adminPage("42"), { Forbidden: () => 0, TimeoutLimitError: () => 0 });

  // a recover handler returns a value only; a function it returns is the value (DL-337)
  // @ts-expect-error a recover handler that returns an op is a compile error: use orElse
  recover(loadUser("1"), { NotFound: () => returns(1) });

  // orElse replaces every typed failure; its handler returns an op: its failures and deps join the result (Q-API-core-01)
  const fallback = op<{ errors: Forbidden; deps: { cache: Cache } }>("fallback")(async () => "cached");
  const viaOp = orElse(loadUser("1"), (e) => { expectType<NotFound | DbError>()(e); return fallback; });
  expectType<Op<User | string, Forbidden, { db: Db } & { cache: Cache }>>()(viaOp);
  // @ts-expect-error an orElse handler that returns a plain value is a compile error
  orElse(loadUser("1"), () => 1);
  const safe = orElse(loadUser("1"), () => returns(undefined));
  expectType<Op<User | undefined, never, { db: Db }>>()(safe);
  const chained = orElse(loadUser("1"), (e) => { expectType<NotFound | DbError>()(e); return fallback; });
  expectType<Op<User | string, Forbidden, { db: Db } & { cache: Cache }>>()(chained);

  expectType<Op<string, NotFound | DbError, { db: Db }>>()(map(loadUser("1"), (u) => u.id));
  expectType<Op<User, "NotFound" | "DbError", { db: Db }>>()(mapError(loadUser("1"), (e) => e.name));
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(tap(loadUser("1"), (u) => console.log(u.id)));

  // after recovering everything, a parent that declares no errors may use it
  op<{ deps: { db: Db } }>("chained")(async ({ use }) => use(total));
  op<{ deps: { db: Db } }>("chained")(async ({ use }) => {
    // @ts-expect-error DbError is still possible after handling only Forbidden and NotFound
    return use(recover(adminPage("42"), { Forbidden: () => 1, NotFound: () => 2 }));
  });
}

// ── 8. provide ───────────────────────────────────────────────────────────────
async function providing() {
  const needsBoth = op<{ deps: { db: Db; cache: Cache } }>("needsBoth")(async () => 1);
  const needsCacheOnly = provide(needsBoth, { db });
  expectType<Op<number, never, Omit<{ db: Db; cache: Cache }, "db">>>()(needsCacheOnly);
  await run(needsCacheOnly, { cache });
  // @ts-expect-error cache is still required
  await run(needsCacheOnly, {});
  // @ts-expect-error cache is still required
  await run(needsCacheOnly);
  // everything provided: deps may be omitted
  await run(provide(needsBoth, { db, cache }));
  // @ts-expect-error wrong type for a provided dep
  provide(needsBoth, { db: 1 });
}

// ── 9. settle / shield (D-01, D-02, N-C08-02) ─────────────────────
async function observing() {
  const settled = settle(loadUser("1"));
  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(settled);

  // usable from a body that declares no errors: settle removes them
  const body = op<{ deps: { db: Db } }>("body")(async ({ use }) => {
    const o = await use(settle(loadUser("1")));
    switch (o.kind) {
      case "ok": return o.value.id;
      case "failure": return o.error.name;
      case "defect": return String(o.defect);
      case "aborted": return String(o.reason);
      default: return o satisfies never;
    }
  });
  expectType<Op<string, never, { db: Db }>>()(body);

  // at the edge `run` reports the same four kinds; no settle needed (DL-27; D-01 premise changed, open)
  const outcome = await run(loadUser("1"), { db });
  expectType<Result<User, NotFound | DbError>>()(outcome);
  // @ts-expect-error `value` exists only on kind 'ok'
  void outcome.value;
  // @ts-expect-error settle is a combinator: its result is an op, not a promise (D-01)
  await use(settle(loadUser("1"))).kind;

  const r = settle(loadUser("1"));
  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(r);
  op<{ errors: Forbidden; deps: { db: Db } }>("r")(async ({ use, fail }) => {
    const res = await use(settle(loadUser("1")));
    if (res.kind !== "ok") return fail(new Forbidden());
    // @ts-expect-error use takes an op, never a Result (D-02)
    await use(res);
    return res.value;
  });

  expectType<Op<User, NotFound | DbError, { db: Db }>>()(shield(loadUser("1")));
}

// ── 10. scope / spawn (RT-02, D-38) ──────────────────────────────────────────
{
  op<{ errors: NotFound | DbError; deps: { db: Db } }>("res")(async ({ use }) => {
    // E and R of the scope are inferred from the enclosing `use`
    const n = await use(scope(async (group) => {
      const t = group.spawn(loadUser("1"), { key: "user" });
      expectType<Task<User, NotFound | DbError>>()(t);
      const o = await t.done;
      expectType<Result<User, NotFound | DbError>>()(o);
      t.abort(new Error("not needed"));
      expectType<number>()(group.size);
      return 1;
    }, { onExit: "abort" }));
    expectType<number>()(n);

    // DL-28: 'abort' (default) or 'join'; DL-17: an explicit bound on the wait
    await use(scope(async (group) => { group.spawn(loadUser("1")); }, { onExit: "join", abandonAfter: 5_000 }));
    // the option may be left out for the compiler (default 'abort'); lint explicit-scope-exit asks for it
    await use(scope(async () => 1));
    // @ts-expect-error onExit is 'abort' or 'join'
    await use(scope(async () => 1, { onExit: "detach" }));
    // @ts-expect-error abandonAfter is a number of ms
    await use(scope(async () => 1, { onExit: "abort", abandonAfter: "5s" }));
    const abandoned = new AbandonedWork({ names: ["loadUser"], ms: 5_000 });
    expectType<readonly string[]>()(abandoned.names);
    return n;
  });

  op<{ errors: NotFound; deps: { db: Db } }>("abandoned")(async ({ use }) => {
    // @ts-expect-error the child can fail with DbError, which the parent does not declare
    return use(scope(async (group) => { group.spawn(loadUser("1")); return 1; }));
  });

  op<{ errors: NotFound | DbError }>("abandoned")(async ({ use }) => {
    // @ts-expect-error the child needs db, which the parent does not have
    return use(scope(async (group) => { group.spawn(loadUser("1")); return 1; }));
  });

  // standalone: declare E and R
  const standalone = scope<number, NotFound | DbError, { db: Db }>(async (group) => { group.spawn(loadUser("1")); return 1; });
  expectType<Op<number, NotFound | DbError, { db: Db }>>()(standalone);
}

// ── 11. all / allSettled / race / any (D-04, D-61) ───────────────────────────
{
  const one = op("one")(async () => 1);
  const two = op<{ errors: NotFound }>("two")(async () => "2");
  const three = op<{ deps: { cache: Cache } }>("three")(async () => true);

  const tuple = all([one, two, three]);
  expectType<Op<[number, string, boolean], NotFound, { cache: Cache }>>()(tuple);

  const record = all({ a: one, b: two, c: three }, { concurrency: 2 });
  expectType<Op<{ a: number; b: string; c: boolean }, NotFound, { cache: Cache }>>()(record);

  const list = all(["1", "2"].map(loadUser), { concurrency: "unbounded" });
  expectType<Op<User[], NotFound | DbError, { db: Db }>>()(list);

  const lazy = all(new Set([one, one]));
  expectType<Op<number[], never, {}>>()(lazy);

  // @ts-expect-error concurrency is a number or 'unbounded'
  all([one], { concurrency: "sequential" });

  const settledTuple = allSettled([one, two]);
  expectType<Op<[Result<number, never>, Result<string, NotFound>], never, {}>>()(settledTuple);
  const settledRecord = allSettled({ a: one, b: two });
  expectType<Op<{ a: Result<number, never>; b: Result<string, NotFound> }, never, {}>>()(settledRecord);

  expectType<Op<number | string, NotFound, {}>>()(race([one, two]));
  expectType<Op<number | string | boolean, NotFound, { cache: Cache }>>()(any([one, two, three]));

  // the combined op needs every member's deps
  op("settledRecord")(async ({ use }) => {
    // @ts-expect-error `three` needs cache
    return use(all([one, three]));
  });
  // and declares every member's failures
  op("settledRecord")(async ({ use }) => {
    // @ts-expect-error `two` can fail with NotFound
    return use(all([one, two]));
  });
  // allSettled has no failures of its own
  op("settledRecord")(async ({ use }) => use(allSettled([one, two])));
}

// ── 12. timeout (D-03) ───────────────────────────────────────────────────────
{
  const bare = timeout(loadUser("1"), 5_000);
  expectType<Op<User, NotFound | DbError | TimeoutLimitError, { db: Db }>>()(bare);

  const withFallback = timeout(loadUser("1"), 5_000, { orElse: () => returns(undefined) });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(withFallback);

  // TimeoutLimitError is a NamedError failure: recover removes it
  const handled = recover(bare, { TimeoutLimitError: (e) => { expectType<number>()(e.ms); return undefined; } });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(handled);

  op<{ errors: NotFound | DbError; deps: { db: Db } }>("handled")(async ({ use }) => {
    // @ts-expect-error a bare timeout adds TimeoutLimitError to E (D-03); the parent does not declare it
    return use(timeout(loadUser("1"), 5_000));
  });
  // @ts-expect-error durations are millisecond numbers only (D-21)
  timeout(loadUser("1"), "5 seconds");
}

// ── 13. resource (D-39) and airlock (DL-16, DL-29) ───────────────────────────
{
  class ConnectFailed extends NamedError("ConnectFailed")<{ cause: unknown }> {}

  // a one-off call: inline airlock, classifier only, no transient list (no retry)
  const connect = airlock({ classify: (cause) => new ConnectFailed({ cause }) })((signal) => dial("db://", { signal }));
  expectType<Op<Conn, ConnectFailed, {}>>()(connect);

  // @ts-expect-error the classifier is required: every failure is typed
  airlock({})((signal: AbortSignal) => dial("db://", { signal }));

  // a library airlock: transient classes are retried by default and removed from the op's failures (DL-16, DL-54)
  class UniqueViolation extends NamedError("UniqueViolation")<{ constraint: string }> {}
  class ConnectionLost extends NamedError("ConnectionLost") { readonly transient = true as const; }
  class PgFailed extends NamedError("PgFailed")<{ code: string | undefined }> {}
  type PgError = UniqueViolation | PgFailed; // the explicit union the airlock module exports
  const pg = airlock({
    classify: (thrown: unknown): UniqueViolation | ConnectionLost | PgFailed => {
      const code = (thrown as { code?: string }).code;
      if (code === "23505") return new UniqueViolation({ constraint: "users_email" });
      if (code === "08006") return new ConnectionLost();
      return new PgFailed({ code });
    },
    transient: [ConnectionLost],
  });
  const rows = pg((signal) => dial("db://", { signal }));
  expectType<Op<Conn, PgError, {}>>()(rows);
  // @ts-expect-error ConnectionLost is transient: it is not in the op's failures, so it cannot be recovered by tag
  recover(rows, { ConnectionLost: () => undefined });
  // @ts-expect-error transient takes classes, not instances
  airlock({ classify: (cause) => new ConnectFailed({ cause }), transient: [new ConnectionLost()] });
  // @ts-expect-error only a class that carries `transient: true` may be listed (DL-54)
  airlock({ classify: (cause) => new ConnectFailed({ cause }), transient: [ConnectFailed] });
  // the named defaults (DL-54, CC-15) and a shared policy object (DL-42)
  expectType<3>()(AIRLOCK_RETRY_TIMES); expectType<100>()(AIRLOCK_RETRY_BASE_MS);
  expectType<2>()(AIRLOCK_RETRY_FACTOR); expectType<2000>()(AIRLOCK_RETRY_MAX_DELAY_MS);
  const policies = { network: { times: 5, base: 200, maxDelay: 5_000 } satisfies AirlockRetry };
  const classifyPg = (cause: unknown): ConnectionLost | PgFailed => (cause ? new ConnectionLost() : new PgFailed({ code: undefined }));
  const tuned = airlock({ classify: classifyPg, transient: [ConnectionLost], retry: policies.network });
  expectType<Op<Conn, PgFailed, {}>>()(tuned((signal) => dial("db://", { signal })));
  // `retry: false` (what the migration writes): nothing is repeated, so the class stays in the failures
  const once = airlock({ classify: classifyPg, transient: [ConnectionLost], retry: false });
  expectType<Op<Conn, ConnectionLost | PgFailed, {}>>()(once((signal) => dial("db://", { signal })));
  // @ts-expect-error retry is a policy object or `false`, not `true`
  airlock({ classify: classifyPg, transient: [ConnectionLost], retry: true });

  const conn = resource(connect, (c) => c.close(), { releaseDeadline: DEFAULT_RELEASE_DEADLINE_MS });
  expectType<Op<Resource<Conn>, ConnectFailed, {}>>()(conn);

  op<{ errors: ConnectFailed }>("conn")(async ({ use }) => {
    await using lease = scope();
    const db2 = await use(lease.adopt(conn));
    return db2.query("select 1");
  });

  // @ts-expect-error release receives the acquired value only (D-39)
  resource(connect, (c: Conn, outcome: Result<unknown, unknown>) => c.close());
}

// ── 13b. Named ops (DL-50), `name` discriminant (DL-58), idempotent marker (DL-48) ──
{
  // @ts-expect-error an op is named at definition (DL-50)
  op()(async () => 1);
  // @ts-expect-error the name is a string
  op(42)(async () => 1);
  expectType<string>()(loadUser("1").name); // the platform's Function.name carries the op's name

  const nf = new NotFound({ id: "1" });
  expectType<"NotFound">()(nf.name);
  // @ts-expect-error failures are told apart by `name`; there is no second discriminant field (DL-58)
  void nf._tag;
  class Clash extends NamedError("Clash")<{ name: string }> {}
  // @ts-expect-error a field called `name` would replace the discriminant: such a class cannot be constructed
  new Clash({ name: "x" });

  // timeout keeps the marker, and only the marker that was there
  const safe = timeout(idempotent(loadUser("1")), 2_000);
  expectType<Op<User, NotFound | DbError | TimeoutLimitError, { db: Db }> & Idempotent>()(safe);
  const unsafe = timeout(loadUser("1"), 2_000);
  expectType<Op<User, NotFound | DbError | TimeoutLimitError, { db: Db }>>()(unsafe);
  // @ts-expect-error an unmarked op has no `idempotent` property
  void unsafe.idempotent;
  // @ts-expect-error idempotent marks an op, not a value
  idempotent(1);
}

// ── 14. Combinators nest inside use() without losing inference ───────────────
{
  op<{ errors: NotFound | DbError; deps: { db: Db } }>("conn")(async ({ use }) => {
    const a = await use(recover(timeout(loadUser("1"), 2_000), { TimeoutLimitError: () => undefined }));
    expectType<User | undefined>()(a);
    const b = await use(timeout(loadUser("1"), 2_000, { orElse: () => returns(1) }));
    expectType<User | number>()(b);
    const c = await use(map(all([loadUser("1"), loadUser("2")]), ([x, y]) => x.id + y.id));
    expectType<string>()(c);
    const d = await use(recover(race([loadUser("1"), timeout(loadUser("2"), 1)]), { TimeoutLimitError: (e) => e.ms }));
    expectType<User | number>()(d);
    const f = await use(orElse(settle(loadUser("1")), () => returns(1)));
    expectType<Result<User, NotFound | DbError> | number>()(f);
    const g = await use(shield(tap(provide(loadUser("1"), {}), () => {})));
    expectType<User>()(g);
    const i = await use(orElse(loadUser("1"), () => returns("later")));
    expectType<User | string>()(i);
    // a handler that only throws (returns never) adds no deps and no failures
    const h = await use(orElse(loadUser("1"), (cause) => { throw new Error("bug", { cause }); }));
    expectType<User>()(h);
    // a handler that returns one of two ops needs the deps of both
    const cached = op<{ deps: { cache: Cache } }>("cached")(async () => "cached");
    // @ts-expect-error the fallback op needs cache, which this parent does not declare
    await use(orElse(loadUser("1"), (err2) => (err2.name === "NotFound" ? cached : returns(0))));
    return 1;
  });
  op<{ deps: { db: Db } }>("cached")(async ({ use }) => {
    const e = await use(settle(timeout(loadUser("1"), 1)));
    expectType<Result<User, NotFound | DbError | TimeoutLimitError>>()(e);
    return 1;
  });
}

void running; void providing; void observing;

// ── H11. Voice decisions of 1 Dec (DL-102, DL-105, DL-108, DL-110, DL-114, DL-122) ──
{
  const child = op<{}>("auditTrail")(async () => undefined);
  const parent = op<{}>("handleOrder")(async ({ attempt, random, waitUntil }) => {
    expectType<number>()(attempt);
    expectType<number>()(random());
    waitUntil(child);
    // @ts-expect-error detached work takes an op, not a promise (DL-102)
    waitUntil(Promise.resolve(1));
    return attempt;
  });
  void parent;
  const late = new TimeoutLimitError({ ms: 500 });
  expectType<"TimeoutLimitError">()(late.name);
  const never: () => never = () => unreachable("no other kind");
  void never;
  // a lease hands back the resource itself; there is no `.value` (DL-110)
  class DialFailed extends NamedError("DialFailed")<{ cause: unknown }> {}
  const open = airlock({ classify: (cause) => new DialFailed({ cause }) })((signal) => dial("db://", { signal }));
  const lease = scope();
  expectType<Op<Conn, DialFailed, {}>>()(lease.adopt(resource(open, (c) => c.close())));
  // @ts-expect-error an acquisition is opaque
  void (null as unknown as Resource<Conn>).value;
}
