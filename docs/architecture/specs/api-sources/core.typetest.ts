// Type-level fixtures for @better-effect/core (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs.

import {
  Tagged, Timeout, OpFailure, AbandonedWork, DEFAULT_RELEASE_DEADLINE_MS,
  op, run, airlock, ok, err,
  map, mapError, tap, orElse, recover, provide,
  settle, asResult, shield, scope, all, allSettled, race, any, timeout, resource,
} from "./core.js";
import type { Op, Result, Outcome, Deps, ValueOf, ErrorOf, Resource, Task, Clock, RunContext } from "./core.js";

// ── helpers ──────────────────────────────────────────────────────────────────
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

// ── fixtures (G2 §4.2 code shape) ────────────────────────────────────────────
type User = { id: string; admin: boolean };
type Db = { query(sql: string, args: unknown[], o: { signal: AbortSignal }): Promise<User[]> };
type Cache = { get(key: string): string | undefined };

class NotFound extends Tagged("NotFound")<{ id: string }> {}
class DbError extends Tagged("DbError")<{ cause: unknown }> {}
class Forbidden extends Tagged("Forbidden") {}

const loadUser = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: Db } }>()(async ({ deps, signal, fail }) => {
    const rows = await deps.db
      .query("select * from users where id=$1", [id], { signal })
      .catch((cause) => fail(new DbError({ cause })));
    if (rows.length === 0) return fail(new NotFound({ id }));
    return rows[0] as User;
  });

const adminPage = (id: string) =>
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>()(async ({ use, fail, now }) => {
    const user = await use(loadUser(id)); // E and R subsets checked
    if (!user.admin) return fail(new Forbidden());
    return { user, at: now() };
  });

type Conn = { query(sql: string): Promise<unknown>; close(): Promise<void> };
declare const dial: (url: string, o: { signal: AbortSignal }) => Promise<Conn>;
declare const db: Db;
declare const cache: Cache;

// ── 1. Tagged ────────────────────────────────────────────────────────────────
{
  const e = new NotFound({ id: "42" });
  expectType<"NotFound">()(e._tag);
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
  const wrong: Forbidden = new (class Other extends Tagged("Other") {})();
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
  const plain = op()(async ({ now }) => now());
  expectType<Op<number, never, {}>>()(plain);

  // an op is a plain function: a hand-written one is an Op too (no brand, D-36)
  const byHand: Op<number, never, {}> = async () => ({ ok: true, value: 1 });
  void byHand;

  // direct call: (deps, ctx?) (D-36)
  const p1: Promise<Result<User, NotFound | DbError>> = loadUser("1")({ db });
  const p2 = loadUser("1")({ db }, { signal: new AbortController().signal });
  void p1; void p2;
  // @ts-expect-error the prototype's `(deps, signal)` call shape is gone: the second argument is a context object
  void loadUser("1")({ db }, new AbortController().signal);
}

// ── 3. Declared errors are checked (DL-02, prototype) ────────────────────────
{
  // fail() with an undeclared error
  op<{ errors: NotFound }>()(async ({ fail }) => {
    // @ts-expect-error Forbidden is not in the declared errors
    return fail(new Forbidden());
  });

  // fail() is not callable when no errors are declared
  op()(async ({ fail }) => {
    // @ts-expect-error nothing is assignable to never
    return fail(new NotFound({ id: "1" }));
  });

  // use() of a sub-op whose errors are not a subset of the declared errors
  op<{ errors: NotFound; deps: { db: Db } }>()(async ({ use }) => {
    // @ts-expect-error loadUser can fail with DbError, which is not declared here
    return use(loadUser("1"));
  });

  // use() of a failing sub-op from an op that declares no errors
  op<{ deps: { db: Db } }>()(async ({ use }) => {
    // @ts-expect-error NotFound | DbError are not declared
    return use(loadUser("1"));
  });

  // a subset is fine, and the value type flows
  op<{ errors: NotFound | DbError | Forbidden; deps: { db: Db } }>()(async ({ use }) => {
    const u = await use(loadUser("1"));
    expectType<User>()(u);
    return u;
  });
}

// ── 4. Declared deps are checked (DL-02, prototype) ──────────────────────────
{
  const needsCache = op<{ deps: { cache: Cache } }>()(async ({ deps }) => deps.cache.get("k"));

  // use() of a sub-op that needs a dep the parent does not declare
  op<{ errors: NotFound | DbError }>()(async ({ use }) => {
    // @ts-expect-error db is missing from the parent's deps
    return use(loadUser("1"));
  });
  op<{ deps: { db: Db } }>()(async ({ use }) => {
    // @ts-expect-error cache is missing from the parent's deps
    return use(needsCache);
  });

  // a superset of deps is fine
  op<{ deps: { db: Db; cache: Cache } }>()(async ({ use }) => use(needsCache));

  // deps in the body are exactly the declared ones
  op<{ deps: { db: Db } }>()(async ({ deps }) => {
    // @ts-expect-error cache was not declared
    return deps.cache;
  });

  // a dep of the wrong type
  op<{ deps: { db: string } }>()(async ({ use }) => {
    // @ts-expect-error db has the wrong type for the sub-op
    return use(loadUser("1"));
  });
}

// ── 5. run: the only runner; never rejects; four kinds (DL-27) ───────────────
async function running() {
  const r = await run(adminPage("42"), { db }, { signal: new AbortController().signal });
  expectType<Outcome<{ user: User; at: number }, NotFound | DbError | Forbidden>>()(r);
  switch (r.kind) {
    case "ok": expectType<{ user: User; at: number }>()(r.value); break;
    case "failure": expectType<NotFound | DbError | Forbidden>()(r.error); break;
    case "defect": expectType<unknown>()(r.defect); break; // the original thrown object
    case "aborted": expectType<unknown>()(r.reason); break;
    default: r satisfies never;
  }
  // @ts-expect-error `run` resolves to an Outcome (kind), not to a Result (ok)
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
  const n = await run(op()(async () => 1));
  expectType<Outcome<number, never>>()(n);
  await run(op()(async () => 1), {}, { random: () => 0.5 });

  // extra keys are accepted through a variable (structural typing, D-36)
  const wide = { db, cache };
  await run(adminPage("42"), wide);

  // the edge spelling of "value or stop" (DL-27): check the kind
  const v = await run(adminPage("42"), { db });
  if (v.kind !== "ok") return;
  expectType<{ user: User; at: number }>()(v.value);
  // OpFailure is never thrown by core; an inbound recipe may construct one for a channel that only takes errors
  const f = new OpFailure(new NotFound({ id: "1" }));
  expectType<NotFound>()(f.error); expectType<NotFound>()(f.cause);

  // clock and random overrides
  const clock: Clock = { now: () => 0, sleep: async () => {}, monotonic: () => 0 };
  const ctx: RunContext = { clock, random: () => 0.25 };
  await run(adminPage("42"), { db }, ctx);
  // @ts-expect-error unknown context field
  await run(adminPage("42"), { db }, { clok: clock });
}

// ── 6. Result ────────────────────────────────────────────────────────────────
{
  const a = ok(42);
  const b = err("boom");
  expectType<{ readonly ok: true; readonly value: number }>()(a);
  expectType<{ readonly ok: false; readonly error: string }>()(b);
  const r: Result<number, string> = Math.random() > 0.5 ? a : b;
  if (r.ok) expectType<number>()(r.value); else expectType<string>()(r.error);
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
  // @ts-expect-error Timeout is not among the failures of adminPage
  recover(adminPage("42"), { Forbidden: () => 0, Timeout: () => 0 });

  // a handler may return an op: its failures and deps join the result (Q-API-core-01)
  const fallback = op<{ errors: Forbidden; deps: { cache: Cache } }>()(async () => "cached");
  const viaOp = recover(loadUser("1"), { NotFound: () => fallback });
  expectType<Op<User | string, DbError | Forbidden, { db: Db } & { cache: Cache }>>()(viaOp);

  // orElse replaces every typed failure
  const safe = orElse(loadUser("1"), () => undefined);
  expectType<Op<User | undefined, never, { db: Db }>>()(safe);
  const chained = orElse(loadUser("1"), (e) => { expectType<NotFound | DbError>()(e); return fallback; });
  expectType<Op<User | string, Forbidden, { db: Db } & { cache: Cache }>>()(chained);

  expectType<Op<string, NotFound | DbError, { db: Db }>>()(map(loadUser("1"), (u) => u.id));
  expectType<Op<User, "NotFound" | "DbError", { db: Db }>>()(mapError(loadUser("1"), (e) => e._tag));
  expectType<Op<User, NotFound | DbError, { db: Db }>>()(tap(loadUser("1"), (u) => console.log(u.id)));

  // after recovering everything, a parent that declares no errors may use it
  op<{ deps: { db: Db } }>()(async ({ use }) => use(total));
  op<{ deps: { db: Db } }>()(async ({ use }) => {
    // @ts-expect-error DbError is still possible after handling only Forbidden and NotFound
    return use(recover(adminPage("42"), { Forbidden: () => 1, NotFound: () => 2 }));
  });
}

// ── 8. provide ───────────────────────────────────────────────────────────────
async function providing() {
  const needsBoth = op<{ deps: { db: Db; cache: Cache } }>()(async () => 1);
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

// ── 9. settle / asResult / shield (D-01, D-02, N-C08-02) ─────────────────────
async function observing() {
  const settled = settle(loadUser("1"));
  expectType<Op<Outcome<User, NotFound | DbError>, never, { db: Db }>>()(settled);

  // usable from a body that declares no errors: settle removes them
  const body = op<{ deps: { db: Db } }>()(async ({ use }) => {
    const o = await use(settle(loadUser("1")));
    switch (o.kind) {
      case "ok": return o.value.id;
      case "failure": return o.error._tag;
      case "defect": return String(o.defect);
      case "aborted": return String(o.reason);
      default: return o satisfies never;
    }
  });
  expectType<Op<string, never, { db: Db }>>()(body);

  // at the edge `run` reports the same four kinds; no settle needed (DL-27; D-01 premise changed, open)
  const outcome = await run(loadUser("1"), { db });
  expectType<Outcome<User, NotFound | DbError>>()(outcome);
  // @ts-expect-error `value` exists only on kind 'ok'
  void outcome.value;
  // @ts-expect-error settle is a combinator: its result is an op, not a promise (D-01)
  await settle(loadUser("1")).kind;

  const r = asResult(loadUser("1"));
  expectType<Op<Result<User, NotFound | DbError>, never, { db: Db }>>()(r);
  op<{ errors: Forbidden; deps: { db: Db } }>()(async ({ use, fail }) => {
    const res = await use(asResult(loadUser("1")));
    if (!res.ok) return fail(new Forbidden());
    // @ts-expect-error use takes an op, never a Result (D-02)
    await use(res);
    return res.value;
  });

  expectType<Op<User, NotFound | DbError, { db: Db }>>()(shield(loadUser("1")));
}

// ── 10. scope / spawn (RT-02, D-38) ──────────────────────────────────────────
{
  op<{ errors: NotFound | DbError; deps: { db: Db } }>()(async ({ use }) => {
    // E and R of the scope are inferred from the enclosing `use`
    const n = await use(scope(async (s) => {
      const t = s.spawn(loadUser("1"), { key: "user" });
      expectType<Task<User, NotFound | DbError>>()(t);
      const o = await t.done;
      expectType<Outcome<User, NotFound | DbError>>()(o);
      t.abort(new Error("not needed"));
      expectType<number>()(s.size);
      return 1;
    }, { onExit: "abort" }));
    expectType<number>()(n);

    // DL-28: 'abort' (default) or 'join'; DL-17: an explicit bound on the wait
    await use(scope(async (s) => { s.spawn(loadUser("1")); }, { onExit: "join", abandonAfter: 5_000 }));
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

  op<{ errors: NotFound; deps: { db: Db } }>()(async ({ use }) => {
    // @ts-expect-error the child can fail with DbError, which the parent does not declare
    return use(scope(async (s) => { s.spawn(loadUser("1")); return 1; }));
  });

  op<{ errors: NotFound | DbError }>()(async ({ use }) => {
    // @ts-expect-error the child needs db, which the parent does not have
    return use(scope(async (s) => { s.spawn(loadUser("1")); return 1; }));
  });

  // standalone: declare E and R
  const standalone = scope<number, NotFound | DbError, { db: Db }>(async (s) => { s.spawn(loadUser("1")); return 1; });
  expectType<Op<number, NotFound | DbError, { db: Db }>>()(standalone);
}

// ── 11. all / allSettled / race / any (D-04, D-61) ───────────────────────────
{
  const one = op()(async () => 1);
  const two = op<{ errors: NotFound }>()(async () => "2");
  const three = op<{ deps: { cache: Cache } }>()(async () => true);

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
  op()(async ({ use }) => {
    // @ts-expect-error `three` needs cache
    return use(all([one, three]));
  });
  // and declares every member's failures
  op()(async ({ use }) => {
    // @ts-expect-error `two` can fail with NotFound
    return use(all([one, two]));
  });
  // allSettled has no failures of its own
  op()(async ({ use }) => use(allSettled([one, two])));
}

// ── 12. timeout (D-03) ───────────────────────────────────────────────────────
{
  const bare = timeout(loadUser("1"), 5_000);
  expectType<Op<User, NotFound | DbError | Timeout, { db: Db }>>()(bare);

  const withFallback = timeout(loadUser("1"), 5_000, { orElse: () => undefined });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(withFallback);

  // Timeout is a Tagged failure: recover removes it
  const handled = recover(bare, { Timeout: (e) => { expectType<number>()(e.ms); return undefined; } });
  expectType<Op<User | undefined, NotFound | DbError, { db: Db }>>()(handled);

  op<{ errors: NotFound | DbError; deps: { db: Db } }>()(async ({ use }) => {
    // @ts-expect-error a bare timeout adds Timeout to E (D-03); the parent does not declare it
    return use(timeout(loadUser("1"), 5_000));
  });
  // @ts-expect-error durations are millisecond numbers only (D-21)
  timeout(loadUser("1"), "5 seconds");
}

// ── 13. resource (D-39) and airlock (DL-16, DL-29) ───────────────────────────
{
  class ConnectFailed extends Tagged("ConnectFailed")<{ cause: unknown }> {}

  // a one-off call: inline airlock, classifier only, no transient list (no retry)
  const connect = airlock({ classify: (cause) => new ConnectFailed({ cause }) })((signal) => dial("db://", { signal }));
  expectType<Op<Conn, ConnectFailed, {}>>()(connect);

  // @ts-expect-error the classifier is required: every failure is typed
  airlock({})((signal: AbortSignal) => dial("db://", { signal }));

  // a library airlock: transient classes are removed from the op's failures (DL-16; retry default open, DV-14)
  class UniqueViolation extends Tagged("UniqueViolation")<{ constraint: string }> {}
  class ConnectionLost extends Tagged("ConnectionLost") {}
  class PgFailed extends Tagged("PgFailed")<{ code: string | undefined }> {}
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

  const conn = resource(connect, (c) => c.close(), { releaseDeadline: DEFAULT_RELEASE_DEADLINE_MS });
  expectType<Op<Resource<Conn>, ConnectFailed, {}>>()(conn);

  op<{ errors: ConnectFailed }>()(async ({ use }) => {
    await using db2 = await use(conn);
    return db2.value.query("select 1");
  });

  // @ts-expect-error release receives the acquired value only (D-39)
  resource(connect, (c: Conn, outcome: Outcome<unknown, unknown>) => c.close());
}

// ── 14. Combinators nest inside use() without losing inference ───────────────
{
  op<{ errors: NotFound | DbError; deps: { db: Db } }>()(async ({ use }) => {
    const a = await use(recover(timeout(loadUser("1"), 2_000), { Timeout: () => undefined }));
    expectType<User | undefined>()(a);
    const b = await use(timeout(loadUser("1"), 2_000, { orElse: () => 1 }));
    expectType<User | number>()(b);
    const c = await use(map(all([loadUser("1"), loadUser("2")]), ([x, y]) => x.id + y.id));
    expectType<string>()(c);
    const d = await use(recover(race([loadUser("1"), timeout(loadUser("2"), 1)]), { Timeout: (e) => e.ms }));
    expectType<User | number>()(d);
    const f = await use(orElse(asResult(loadUser("1")), () => 1));
    expectType<Result<User, NotFound | DbError> | number>()(f);
    const g = await use(shield(tap(provide(loadUser("1"), {}), () => {})));
    expectType<User>()(g);
    // a handler may be asynchronous: its promise is awaited
    const i = await use(orElse(loadUser("1"), async () => "later"));
    expectType<User | string>()(i);
    // a handler that only throws (returns never) adds no deps and no failures
    const h = await use(orElse(loadUser("1"), (cause) => { throw new Error("bug", { cause }); }));
    expectType<User>()(h);
    // a handler returning a value on one branch and an op on the other needs that op's deps
    const cached = op<{ deps: { cache: Cache } }>()(async () => "cached");
    // @ts-expect-error the fallback op needs cache, which this parent does not declare
    await use(orElse(loadUser("1"), (err2) => (err2._tag === "NotFound" ? cached : 0)));
    return 1;
  });
  op<{ deps: { db: Db } }>()(async ({ use }) => {
    const e = await use(settle(timeout(loadUser("1"), 1)));
    expectType<Outcome<User, NotFound | DbError | Timeout>>()(e);
    return 1;
  });
}

void running; void providing; void observing;
