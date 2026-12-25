// @better-effect/recipe-workers — examples and recipes (API spec, phase 2 step 2).
// Type-checked against @cloudflare/workers-types 5.20261129.1 as the global environment (no DOM lib),
// hono 4.13.23, drizzle-orm 0.45.4, @opentelemetry/sdk-trace 3.1.1 (see recipe-workers.md §3).
// Clean room (ST-46): written for better-effect. §6.4–6.6 are recipes, not exports (⚑ D-14, D-57, D-44).
import { DurableObject } from "cloudflare:workers";
import { Hono } from "hono";
import type { Context } from "hono";
import { drizzle as drizzleD1 } from "drizzle-orm/d1";
import { drizzle as drizzleDo } from "drizzle-orm/durable-sqlite";
import { sqliteTable, text, integer } from "drizzle-orm/sqlite-core";
import { eq, sql } from "drizzle-orm";
import { TracerProvider } from "@opentelemetry/sdk-trace";
import { NamedError, op, recover, run, unwrap, airlock, type Op } from "./core.js";
import { wire } from "./wire.js";
import { workerHandler } from "./recipe-workers.js";
import { opRoute } from "./recipe-hono.js";

interface Env {
  DB: D1Database;
  COUNTER: DurableObjectNamespace<Counter>;
}

const users = sqliteTable("users", { id: text("id").primaryKey(), name: text("name").notNull(), visits: integer("visits").notNull() });
type D1Db = ReturnType<typeof drizzleD1>;

class NotFound extends NamedError("NotFound")<{ id: string }> {}
class DbError extends NamedError("DbError")<{ cause: unknown }> {}

const loadUser = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: D1Db } }>("loadUser")(async ({ deps, fail }) => {
    const row = await deps.db.select().from(users).where(eq(users.id, id)).get().catch((cause: unknown) => fail(new DbError({ cause })));
    return row ?? fail(new NotFound({ id }));
  });

// ── 6.1 fetch + scheduled + flush, deps once per isolate (RT-04) ──────────────
const provider = new TracerProvider({});

type AppDeps = { db: D1Db };
const app = new Hono<{ Bindings: { deps: AppDeps } }>();
app.get("/users/:id", async (c) => {
  const r = await recover(loadUser(c.req.param("id")), { NotFound: () => null })({ deps: c.env.deps, signal: c.req.raw.signal });
  if (r.kind !== "ok") return c.json({ error: r.kind === "failure" ? r.error.name : r.kind }, 500);
  // Respond now, finish later. At this edge (outside an op) the platform's own `waitUntil` takes the run;
  // inside an op write `waitUntil(touchVisit(id))` from the op context (DL-102).
  c.executionCtx.waitUntil(run(touchVisit(c.req.param("id")), c.env.deps));
  return r.value ? c.json(r.value) : c.notFound();
});

// 6.1b The same route through @better-effect/recipe-hono: the deps function receives the Hono context,
//      so it reads the per-invocation view that workerHandler passes to app.fetch (S-workers-04).
type AppEnv = { Bindings: { deps: AppDeps } };
const getUserResponse = (id: string) =>
  op<{ errors: NotFound | DbError; deps: { db: D1Db } }>("getUserResponse")(async ({ use }) => Response.json(await use(loadUser(id))));
const opApp = new Hono<AppEnv>();
opApp.get("/users/:id", opRoute((c) => getUserResponse(c.req.param("id")!), {
  deps: (_signal, c: Context<AppEnv>) => c.env.deps,
  failures: { NotFound: 404, DbError: 503 },
}));

const touchVisit = (id: string) =>
  op<{ deps: { db: D1Db } }>("touchVisit")(async ({ deps }) => {
    await deps.db.update(users).set({ visits: sql`${users.visits} + 1` }).where(eq(users.id, id)).run();
  });

const purgeInactive = op<{ deps: { db: D1Db } }>("purgeInactive")(async ({ deps }) => {
  await deps.db.delete(users).where(eq(users.visits, 0)).run();
});

// DL-32: the wiring is lazy and is an op. This recipe draft runs it and hands the built deps on.
const buildDeps = async (env: Env, signal: AbortSignal) => {
  const built = await run(wire({ db: () => drizzleD1(env.DB) }), {}, { signal });
  if (built.kind !== "ok") throw built.kind === "defect" ? built.defect : new Error(`deps build ended: ${built.kind}`);
  return built.value;
};

export default workerHandler({
  deps: buildDeps,
  fetch: (request, deps, inv) => app.fetch(request, { deps }, inv.ctx),
  scheduled: () => purgeInactive,
  flush: () => provider.forceFlush(),
});

// ── 6.2 Queue consumer: ack on ok, retry on typed failure (per message) ───────
class RateLimited extends NamedError("RateLimited")<{ retryAfter: number }> {} // retryAfter in ms
declare const sendEmail: (to: string) => Op<void, RateLimited | NotFound, { db: D1Db }>;

export const mailer = workerHandler({
  deps: (env: Env) => ({ db: drizzleD1(env.DB) }),
  queue: {
    message: (body: { to: string }) => sendEmail(body.to),
    retryDelay: (e) => (e.name === "RateLimited" ? e.retryAfter : undefined),
    concurrency: 4,
  },
});

// ── 6.3 Recipe: a Durable Object method runs an op (⚑ D-14 / Q-C15-01; Q-C37-01) ──
const counters = sqliteTable("counters", { name: text("name").primaryKey(), value: integer("value").notNull() });
type DoDb = ReturnType<typeof drizzleDo>;

const add = (name: string, n: number) =>
  op<{ deps: { db: DoDb } }>("add")(async ({ deps }) => {
    // Durable Object SQLite is synchronous: one call is one implicit transaction.
    deps.db.insert(counters).values({ name, value: n }).onConflictDoUpdate({ target: counters.name, set: { value: sql`${counters.value} + ${n}` } }).run();
    return deps.db.select().from(counters).where(eq(counters.name, name)).get()?.value ?? 0;
  });

export class Counter extends DurableObject<Env> {
  readonly deps: { db: DoDb };
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.deps = { db: drizzleDo(ctx.storage) };
  }
  async add(name: string, n: number): Promise<number> {
    // `run` never rejects (DL-27). An RPC method has only "return" and "throw", so this recipe
    // throws through `unwrap` (DL-62): the typed failure itself, a defect as the original object.
    return unwrap(await run(add(name, n), this.deps));
  }
  /** Raw access without a builder (the Kysely-free path of Q-C37-01). */
  total(): number {
    const row = this.ctx.storage.sql.exec<{ total: number }>("select coalesce(sum(value), 0) as total from counters").one();
    return row.total;
  }
}

// ── 6.4 Recipe: D1 has no interactive transactions; use one atomic batch (⚑ D-57 / Q-C36-02) ──
export const renameAndCount = (id: string, name: string) =>
  op<{ errors: DbError; deps: { db: D1Db } }>("renameAndCount")(async ({ deps, use }) =>
    use(
      airlock({ classify: (cause) => new DbError({ cause }) })(
        () =>
          deps.db.batch([
            deps.db.update(users).set({ name }).where(eq(users.id, id)),
            deps.db.update(users).set({ visits: sql`${users.visits} + 1` }).where(eq(users.id, id)),
          ]),
      ),
    ),
  );

// ── 6.5 Recipe: the Workers runtime's own custom spans (⚑ D-44 / Q-C24-02, candidate d not adopted) ──
// With `observability.traces.enabled`, the runtime traces fetch and binding calls itself; a custom span
// is opened with the runtime API, which picks its parent from the async context (no explicit parent).
export const withRuntimeSpan = <A>(ctx: ExecutionContext, name: string, f: () => Promise<A>): Promise<A> =>
  ctx.tracing.enterSpan(name, () => f());
