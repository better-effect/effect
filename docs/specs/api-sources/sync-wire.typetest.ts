// Type-level fixtures for @better-effect/sync and @better-effect/wire (API spec, phase 2 step 2).
// Checked with: tsc --noEmit --strict --erasableSyntaxOnly --target es2024 --lib es2024,esnext.disposable,dom
// Every `@ts-expect-error` is a compile-time guarantee: if the line stops being an error, tsc fails.
// Erasable syntax only (C-09). Nothing here runs.

import { NamedError, op, run, unwrap, airlock, scope, settle, provide, ok, err } from "./core.js";
import type { Op, Result, Task, Resource } from "./core.js";
import { channel, topic, semaphore, gate, taskSlot, taskMap } from "./sync.js";
import type { Channel, Sender, Receiver, Topic, Subscription, Permit, Gate, TaskSlot, TaskMap } from "./sync.js";
import { wire, lazy, keyed, KeyedAtCapacity, WIRE_DEFAULTS } from "./wire.js";
import type { Factories, FactoryContext, Lazy, Keyed, Lease, WiredDeps, Wiring } from "./wire.js";

// ── helpers ──────────────────────────────────────────────────────────────────
type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<Expected>(): <Actual>(value: Actual & (Equal<Actual, Expected> extends true ? unknown : never)) => void;

type Job = { id: string };
class Boom extends NamedError("Boom")<{ at: number }> {}
interface Db { query(sql: string, signal: AbortSignal): Promise<number> }
interface Cfg { url: string }
interface Mailer { send(to: string, signal: AbortSignal): Promise<void> }
declare function openDb(url: string): Db & AsyncDisposable;
declare const signal: AbortSignal;

// ── channel ──────────────────────────────────────────────────────────────────
async function channels() {
  const ch = channel<Job>(100);
  expectType<Promise<boolean>>()(ch.send({ id: "1" }, { signal }));
  expectType<boolean>()(ch.trySend({ id: "2" }));
  expectType<Job | undefined>()(await ch.receive({ signal }));
  expectType<Job[]>()(ch.tryReceiveAll({ max: 10 }));
  expectType<boolean>()(ch.close({ reason: "deploy", discard: true }));
  expectType<unknown>()(ch.closeReason);
  for await (const job of ch) expectType<Job>()(job);
  const tx: Sender<Job> = ch;
  const rx: Receiver<Job> = ch;
  void tx; void rx;
  channel<number>(2, { overflow: "slide" });
  channel<null | string>(0);
  channel<Job>(0, { overflow: "slide", handOff: "newest" });
  // @ts-expect-error handOff accepts only first or newest
  channel<Job>(0, { overflow: "slide", handOff: "oldest" });
  // @ts-expect-error capacity is required (CC-15, D-15)
  channel<Job>();
  // @ts-expect-error the capacity is the first argument, not an option (DL-204)
  channel<Job>({ capacity: 1 });
  // @ts-expect-error `undefined` marks the end of a channel (D-48 / Q-B-coreconc03-02)
  channel<string | undefined>(1);
  // @ts-expect-error unknown overflow mode
  channel<Job>(1, { overflow: "block" });
  // @ts-expect-error no typed failure on a channel (D-06 / Q-C10-03)
  ch.fail(new Boom({ at: 1 }));
  // @ts-expect-error no peek (D-48 / Q-C10-04)
  ch.peek();
  const recv: Receiver<Job> = ch;
  // @ts-expect-error a receiver view cannot send
  recv.send({ id: "x" });
}

async function channelFailures(fail: (error: undefined) => never) {
  const error = undefined;
  const failure = err(error);
  const first = channel<Result<Job, undefined>>(1, { overflow: "drop" });
  // @ts-expect-error a Result requires a kind discriminant (DL-62)
  channel<Result<Job, undefined>>(1).trySend({ ok: false, error });
  first.trySend(ok({ id: "1" }));
  const sent = await first.send(failure, { signal });
  if (!first.close(sent ? undefined : { reason: failure })) return fail(error);
  const second = channel<Result<Job, undefined>>(1, { overflow: "drop" });
  second.trySend(ok({ id: "2" }));
  const placed = second.trySend(failure);
  if (!second.close(placed ? undefined : { reason: failure })) return fail(error);
  const sliding = channel<Result<Job, undefined>>(0, { overflow: "slide" });
  if (!sliding.close({ reason: failure })) return fail(error);
  const accepted = channel<Result<Job, undefined>>(1, { overflow: "slide" });
  accepted.trySend(ok({ id: "3" }));
  const replaced = accepted.trySend(failure);
  if (!accepted.close(replaced ? undefined : { reason: failure })) return fail(error);
  for (const ch of [first, second, sliding, accepted]) {
    for await (const item of ch) if (item.kind === "failure") expectType<undefined>()(item.error);
    const reason = ch.closeReason;
    if (typeof reason === "object" && reason !== null && "kind" in reason &&
        reason.kind === "failure" && "error" in reason) expectType<unknown>()(reason.error);
  }
  const prior = channel<Result<Job, undefined>>(1);
  prior.close({ reason: "first" });
  const offered = prior.trySend(failure);
  if (!prior.close(offered ? undefined : { reason: failure })) return fail(error);
}

// ── topic ────────────────────────────────────────────────────────────────────
async function topics() {
  const t = topic<Job>(16, { overflow: "drop", replay: 1 });
  {
    using sub = t.subscribe();
    expectType<Subscription<Job>>()(sub);
    expectType<Job | undefined>()(await sub.receive({ signal }));
    expectType<Job[]>()(sub.tryReceiveAll({ max: 1 }));
    expectType<number>()(sub.size);
    expectType<unknown>()(sub.closeReason);
  }
  expectType<Promise<boolean>>()(t.publish({ id: "1" }, { signal }));
  expectType<number>()(t.subscribers);
  expectType<unknown>()(t.closeReason);
  // @ts-expect-error capacity is required
  topic<Job>({ replay: 2 });
  // @ts-expect-error a subscription is read-only
  t.subscribe().publish({ id: "x" });
}

// ── semaphore ────────────────────────────────────────────────────────────────
async function semaphores() {
  const sem = semaphore(10);
  {
    using p = await sem.acquire({ permits: 2, signal, partition: "tenant-a" });
    expectType<Permit>()(p);
  }
  const maybe = sem.tryAcquire({ permits: 3 });
  expectType<Permit | undefined>()(maybe);
  // @ts-expect-error tryAcquire never waits, so it takes no signal
  sem.tryAcquire({ signal });
  expectType<void>()(sem.resize(20));
  // @ts-expect-error a permit has no partial release (Q-B-coreconc05-05)
  (await sem.acquire()).release(1);
}

// ── one-shot cell: the platform's Promise.withResolvers (DL-34; sync exports none) ─
const waiter = (cell: PromiseWithResolvers<number>) =>
  op<{ errors: Boom }>("waiter")(async ({ use }) => {
    // a signal-aware wait: the inline airlock ends at once when the op's signal aborts
    const n = await use(airlock({ classify: () => new Boom({ at: 0 }) })(() => cell.promise));
    expectType<number>()(n);
    return n + 1;
  });
function cells() {
  const cell = Promise.withResolvers<number>();
  cell.resolve(1);
  const typed = Promise.withResolvers<Result<number, Boom>>(); // a typed failure is a resolved Result
  typed.resolve({ kind: "failure", error: new Boom({ at: 2 }) });
  // @ts-expect-error the one-shot cell export was removed from sync (DL-34)
  void import("./sync.js").then((m) => m.deferred);
  void waiter;
}

// ── gate ─────────────────────────────────────────────────────────────────────
async function gates() {
  const g: Gate = gate();
  g.pulse();
  await g.wait(signal);
  expectType<boolean>()(g.isOpen);
}

// ── taskSlot / taskMap ───────────────────────────────────────────────────────
const tick = op<{ errors: Boom; deps: { db: Db } }>("tick")(async () => 1);
const needsMailer = op<{ deps: { mailer: Mailer } }>("needsMailer")(async () => "sent");
const slots = op<{ errors: Boom; deps: { db: Db } }>("slots")(async ({ use }) =>
  use(
    scope(async (group) => {
      using slot = taskSlot(group);
      const h = slot.run(tick, { ifBusy: "skip" });
      expectType<Task<number, Boom>>()(h);
      using tasks = taskMap(group);
      tasks.run("a", tick);
      expectType<boolean>()(tasks.delete("a"));
      expectType<boolean>()(tasks.delete("a", new Error("stop")));
      // @ts-expect-error -- [tm-delete:8] [regression] delete takes only a key and an optional reason
      tasks.delete("a", undefined, signal);
      // @ts-expect-error -- [tm-delete:9] [regression] the map has no remove alias
      tasks.remove("a");
      expectType<Task<unknown, Boom> | undefined>()(tasks.get("a"));
      // @ts-expect-error the child's deps must be satisfied by the scope's deps
      slot.run(needsMailer);
      return h;
    }, { onExit: "abort" }),
  ),
);
void slots;

// ── wire ─────────────────────────────────────────────────────────────────────
const usersRepo = ({ db }: { db: Db }) => ({ count: (signal: AbortSignal) => db.query("select 1", signal) });
type AppDeps = { config: Cfg; db: Db & AsyncDisposable; users: ReturnType<typeof usersRepo> };

async function wiring() {
  // lazy (DL-32): `wire` returns the wiring at once and builds nothing; no `await` here
  await using app = wire({
    config: () => ({ url: "postgres://" }) as Cfg,
    db: ({ config }: { config: Cfg }) => openDb(config.url),
    users: usersRepo,
    mailer: async (_: unknown, { signal }) => ({ send: async (to: string, s: AbortSignal) => void [to, s, signal] }) as Mailer,
  });
  expectType<boolean>()(app.built);
  // the wiring is an op: the first run builds, later runs share the built deps
  const built = await run(app, {}, { signal });
  if (built.kind !== "ok") return;
  const deps = built.value;
  expectType<Cfg>()(deps.config);
  expectType<Promise<number>>()(deps.users.count(signal));
  const r = await run(tick, deps);
  expectType<Result<number, Boom>>()(r);
  // no factory declares a typed failure, so the build cannot end in one
  expectType<Result<WiredDeps<{ config: () => Cfg }>, never>>()(await run(wire({ config: () => ({ url: "x" }) as Cfg })));
  // @ts-expect-error the wiring is not the deps: run it (or `use` it) first
  await run(tick, app);
  // @ts-expect-error disposal is on the wiring, not on the built deps
  deps[Symbol.asyncDispose];

  // typed build failures (DL-32, Q-C09-04 closed: yes): a factory declares them on its context
  class DbUnavailable extends NamedError("DbUnavailable")<{ cause: unknown }> {}
  class BadConfig extends NamedError("BadConfig") {}
  const loadCfg = op<{ errors: BadConfig }>("loadCfg")(async () => ({ url: "x" }) as Cfg);
  const fallible = wire({
    config: (_: {}, { use }: FactoryContext<BadConfig>) => use(loadCfg),
    db: async ({ config }: { config: Cfg }, { fail }: FactoryContext<DbUnavailable>) => {
      try { return openDb(config.url); } catch (cause) { return fail(new DbUnavailable({ cause })); }
    },
    users: usersRepo,
  });
  const b = await run(fallible);
  if (b.kind === "failure") expectType<DbUnavailable | BadConfig>()(b.error);
  if (b.kind === "ok") expectType<Db & AsyncDisposable>()(b.value.db);
  // inside an op the wiring is used like any other op, and its failures must be declared
  op<{ errors: DbUnavailable | BadConfig }>("b")(async ({ use }) => (await use(fallible)).users.count(signal));
  op("b")(async ({ use }) => {
    // @ts-expect-error the build can fail with DbUnavailable | BadConfig, which this op does not declare
    return use(fallible);
  });
  // @ts-expect-error `fail` takes the failure the context declares
  wire({ config: (_: {}, { fail }: FactoryContext<BadConfig>) => fail(new DbUnavailable({ cause: 1 })) });

  // whole-map typing with `satisfies`: inputs need no annotation
  await using a2 = wire({
    config: () => ({ url: "x" }),
    db: ({ config }) => openDb(config.url),
    users: ({ db }) => usersRepo({ db }),
  } satisfies Factories<AppDeps>);
  const d2 = await run(a2);
  if (d2.kind === "ok") expectType<Cfg>()(d2.value.config);

  // detached work (DL-102): `waitUntil(op)` on the op context; the op may require any dep the caller has
  const notify = op<{ deps: { mailer: Mailer } }>("notify")(async ({ deps, signal }) => deps.mailer.send("a@b", signal));
  const handler = op<{ deps: { mailer: Mailer } }>("handler")(async ({ waitUntil }) => {
    waitUntil(notify);
    // @ts-expect-error detached work takes an op, not a promise: wrap it in an op (DL-102)
    waitUntil(Promise.resolve(1));
    return "accepted";
  });
  await run(handler, deps);
  await run(handler, deps, { signal, waitUntil: app.waitUntil, shutdown: app.shutdown });

  // @ts-expect-error a factory reads a key that no factory builds
  await using e1 = wire({ users: usersRepo });
  // @ts-expect-error a factory reads a key of the wrong type
  await using e2 = wire({ db: () => 42, users: usersRepo });
  // @ts-expect-error unannotated input (Q-API-wire-01): declare it or use `satisfies Factories<…>`
  wire({ config: () => ({ url: "x" }) as Cfg, db: ({ config }) => openDb(config.url) });
  // @ts-expect-error `background` is reserved
  await using e3 = wire({ background: () => 1 });
  // a wiring is an op (DL-32): it runs with `run`
  expectType<Wiring<{ readonly config: () => number }>>()(wire({ config: () => 1 }));
}

// ── lazy ─────────────────────────────────────────────────────────────────────
async function lazies() {
  // one wiring per warm container needs no `lazy` around it (DL-32): it is lazy itself
  const app = wire({ db: () => openDb("x"), users: usersRepo });
  const built = await run(app, {}, { signal });
  if (built.kind !== "ok") return;
  expectType<Db & AsyncDisposable>()(built.value.db);
  await run(tick, built.value);
  // a lazy handle is an op, like a wiring (DL-61); its build function receives a FactoryContext
  const token = lazy(async ({ signal: s }) => ({ accessToken: String(s.aborted) }), { idleTtl: 60_000 });
  expectType<Lazy<{ accessToken: string }, never>>()(token);
  expectType<Result<{ accessToken: string }, never>>()(await run(token, {}, { signal }));
  {
    // leases hand back the resource itself (DL-110): adopt the acquisition into a lease
    await using lease = scope();
    const tok = unwrap(await run(lease.adopt(token.lease), {}, { signal }));
    expectType<{ accessToken: string }>()(tok);
    expectType<string>()(tok.accessToken);
  }
  expectType<Op<void, never, {}>>()(token.refresh);
  token.invalidate();
  // @ts-expect-error an acquisition is opaque: adopt it into a lease to get the value (DL-110)
  unwrap(await run(token.lease)).deps;
  // @ts-expect-error the handle is an op: its result is a Result, not the value (DL-61)
  (await token({})).accessToken;

  // typed build failures for lazy (DL-61, Q-P3-35): declared on the context, raised with fail
  class TokenDenied extends NamedError("TokenDenied")<{ status: number }> {}
  const guarded = lazy(async ({ fail }: FactoryContext<TokenDenied>) => (Math.random() > 0.5 ? { accessToken: "t" } : fail(new TokenDenied({ status: 403 }))));
  expectType<Lazy<{ accessToken: string }, TokenDenied>>()(guarded);
  expectType<Op<Lease<{ accessToken: string }>, TokenDenied, {}>>()(guarded.lease);
  expectType<Op<void, TokenDenied, {}>>()(guarded.refresh);
  const viaRun = await run(guarded);
  if (viaRun.kind === "failure") expectType<TokenDenied>()(viaRun.error);
  // @ts-expect-error the build failure of a lazy handle must be declared by the op that uses it
  op("needsToken")(async ({ use }) => use(guarded));
  // @ts-expect-error a factory that declares no failure cannot call fail
  lazy(({ fail }) => fail(new TokenDenied({ status: 403 })));

  // eager build for servers, and the failed-build policy (DL-61)
  const eager = wire({ db: () => openDb("x") }, { eager: true, onBuildFailure: "keep" });
  expectType<Wiring<{ readonly db: () => Db & AsyncDisposable }>>()(eager);
  expectType<false>()(WIRE_DEFAULTS.eager); expectType<"retry">()(WIRE_DEFAULTS.onBuildFailure);
  // @ts-expect-error eager is a boolean
  wire({ db: () => openDb("x") }, { eager: "yes" });
}

// ── keyed ────────────────────────────────────────────────────────────────────
const pools = keyed((tenant: string, { signal }) => openDb(`postgres://${tenant}?${signal.aborted}`), {
  idleTtl: 60_000,
  capacity: 100,
  ttl: (db, tenant) => (tenant.startsWith("tmp") ? 1_000 : Infinity),
});
const perTenant = (tenant: string) =>
  op<{ errors: KeyedAtCapacity }>("perTenant")(async ({ use, signal }) => {
    await using lease = scope();
    const db = await use(lease.adopt(pools.get(tenant)));
    expectType<Db & AsyncDisposable>()(db);
    return db.query("select 1", signal);
  });
function keyedHandles() {
  expectType<Keyed<string, Db & AsyncDisposable>>()(pools);
  expectType<Op<Lease<Db & AsyncDisposable>, KeyedAtCapacity, {}>>()(pools.get("a"));
  expectType<Lease<Db & AsyncDisposable> | undefined>()(pools.peek("a"));
  expectType<string[]>()(pools.keys());
  const full = new KeyedAtCapacity({ capacity: 100 });
  expectType<"KeyedAtCapacity">()(full.name);
  expectType<1000>()(WIRE_DEFAULTS.keyedCapacity);
  const lease: Resource<number> = null as unknown as Lease<number>;
  void lease; void perTenant;
  // @ts-expect-error a KeyedAtCapacity failure must be declared by the caller
  op<{}>("lease")(async ({ use }) => use(pools.get("a")));
  // @ts-expect-error no per-call deps (D-40 / Q-B-coreconc03-12)
  pools.get("a", { deps: {} });
  // @ts-expect-error no preload option (D-40 / Q-B-coreconc02-08); keys built at startup go in `eager` (DL-67)
  keyed((k: string) => k, { preload: ["a"] });
  // eager: a list of keys built at startup (DL-67, Q-P3-40)
  const regions = keyed((region: "eu" | "us", { signal }) => openDb(`postgres://${region}?${signal.aborted}`), { eager: ["eu", "us"] });
  expectType<Keyed<"eu" | "us", Db & AsyncDisposable>>()(regions);
  // @ts-expect-error an eager key must have the key type of the factory
  keyed((region: "eu" | "us", { signal }) => openDb(`postgres://${region}?${signal.aborted}`), { eager: ["eu", "asia"] });
  // @ts-expect-error eager is a list of keys, not a boolean (that is wire's eager)
  keyed((k: string) => k, { eager: true });

  // typed build failures for keyed (DL-61, Q-P3-35): they join KeyedAtCapacity in the failures of get and refresh
  class TenantUnknown extends NamedError("TenantUnknown")<{ tenant: string }> {}
  const strict = keyed((tenant: string, { fail }: FactoryContext<TenantUnknown>) => (tenant === "" ? fail(new TenantUnknown({ tenant })) : openDb(tenant)));
  expectType<Keyed<string, Db & AsyncDisposable, TenantUnknown>>()(strict);
  expectType<Op<Lease<Db & AsyncDisposable>, KeyedAtCapacity | TenantUnknown, {}>>()(strict.get("a"));
  expectType<Op<void, KeyedAtCapacity | TenantUnknown, {}>>()(strict.refresh("a"));
  // @ts-expect-error the factory's typed failure must be declared by the caller
  op<{ errors: KeyedAtCapacity }>("strictLease")(async ({ use }) => use(strict.get("a")));
  // @ts-expect-error the second argument of a keyed factory is a FactoryContext, not a bare signal (DL-61)
  keyed((tenant: string, signal: AbortSignal) => openDb(`${tenant}${signal.aborted}`));
}

void channels; void channelFailures; void topics; void semaphores; void cells; void gates; void wiring; void lazies; void keyedHandles;
void settle; void provide;
export type { Channel, Topic, TaskSlot, TaskMap, WiredDeps };
