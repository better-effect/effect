// Examples of @better-effect/sync and @better-effect/wire (sync.md §6, wire.md §6), compiled with the declarations.
// In the spec the imports read "@better-effect/core", "@better-effect/sync", "@better-effect/wire",
// "@better-effect/schema", "@better-effect/opentelemetry" and "valibot". Erasable syntax only. Nothing here runs.
import { NamedError, op, run, unwrap, scope, recover, airlock } from "./core.js";
import { channel, topic, semaphore, gate } from "./sync.js";
import { wire, lazy, keyed, KeyedAtCapacity } from "./wire.js";
import { decode } from "./schema.js";
import { withSpan } from "./otel.js";
import { z } from 'zod/mini';

interface Db extends AsyncDisposable {
  query(sql: string, args: unknown[], signal: AbortSignal): Promise<{ id: string }[]>;
}
declare function openDb(url: string): Promise<Db>;
interface Mailer { send(to: string, body: string, signal: AbortSignal): Promise<void> }
declare const env: { DATABASE_URL: string };
class DbError extends NamedError("DbError")<{ cause: unknown }> {}

// ── 1. Work queue: one producer, three workers, end of queue is a value ─────────
type Job = { id: string };
const handle = (job: Job) =>
  op<{ errors: DbError; deps: { db: Db } }>("handle")(async ({ deps, signal }) => {
    await deps.db.query("update jobs set done = true where id = $1", [job.id], signal);
  });

export const drainJobs = (jobs: Job[]) =>
  op<{ errors: DbError; deps: { db: Db } }>("drainJobs")(async ({ use, signal }) =>
    use(
      scope(async (group) => {
        const ch = channel<Job>({ capacity: 100 });
        group.spawn(
          op<{ errors: DbError; deps: { db: Db } }>("ch")(async () => {
            try {
              for (const job of jobs) if (!(await ch.send(job, signal))) break;
            } finally {
              ch.close(); // graceful: workers still get what was accepted
            }
          }),
        );
        for (let i = 0; i < 3; i++) {
          group.spawn(
            op<{ errors: DbError; deps: { db: Db } }>("i")(async ({ use }) => {
              for (let job = await ch.receive(signal); job !== undefined; job = await ch.receive(signal)) {
                await use(handle(job));
              }
            }),
          );
        }
        await ch.done; // the workers end by themselves once the channel is closed and empty
        return jobs.length;
      }, { onExit: "join" }), // wait for the workers; Q-API-core-04 re-decided 29 Nov evening: abort (DL-28) is the default, so 'join' is stated
    ),
  );

// ── 2. Broadcast with replay: late subscribers start from the latest price ───────
export async function priceFeed(signal: AbortSignal) {
  const prices = topic<number>({ capacity: 64, overflow: "slide", replay: 1 });
  await prices.publish(101, signal);
  using sub = prices.subscribe(); // receives 101 first, then live prices
  prices.close();
  const seen: number[] = [];
  for await (const p of sub) seen.push(p);
  return seen;
}

// ── 3. Per-tenant fairness on a shared limit, with a span around the query ───────
const dbSlots = semaphore(20);
export const tenantQuery = (tenant: string, sql: string) =>
  withSpan(
    "tenant.query",
    op<{ errors: DbError; deps: { db: Db } }>("tenantQuery")(async ({ deps, signal, fail }) => {
      using _permit = await dbSlots.acquire({ partition: tenant, signal });
      return deps.db.query(sql, [tenant], signal).catch((cause) => fail(new DbError({ cause })));
    }),
  );

// ── 4. Composition root at the edge: one lazy wiring per warm container (DL-32) ──
const Signup = z.object({ email: z.string() });
const signup = (input: unknown) =>
  op<{ errors: DbError | import("./schema.js").ParseError; deps: { db: Db; mailer: Mailer } }>("signup")(
    async ({ use, deps, signal, fail, waitUntil }) => {
      const { email } = await use(decode(Signup)(input));
      await deps.db.query("insert into users(email) values ($1)", [email], signal).catch((cause) => fail(new DbError({ cause })));
      waitUntil(
        op<{ deps: { mailer: Mailer } }>("sendWelcomeMail")(async ({ deps, signal }) => deps.mailer.send(email, "welcome", signal)),
      ); // respond now, mail later (D-05)
      return { email };
    },
  );

// Builds nothing here. The first request builds; requests that arrive meanwhile share that
// build; later requests reuse the deps. A failed build is not cached: the next request tries again.
const app = wire({
  db: () => openDb(env.DATABASE_URL), // disposed with the wiring: Db is AsyncDisposable
  mailer: (): Mailer => ({ send: async () => {} }),
});

const toResponse = (error: DbError | import("./schema.js").ParseError): Response =>
  Response.json({ error: error.name }, { status: error.name === "ParseError" ? 400 : 503 });

export async function fetchHandler(req: Request): Promise<Response> {
  const built = await run(app, {}, { signal: req.signal });
  if (built.kind !== "ok") return new Response(null, { status: 503 }); // a typed build failure, a defect or an abort
  const outcome = await run(signup(await req.json()), built.value, { signal: req.signal });
  if (outcome.kind === "failure") return toResponse(outcome.error);
  return Response.json(unwrap(outcome), { status: 201 }); // a defect or an abort is thrown again; the platform answers
}

// ── 5. One pool per tenant, leased, with a typed "too many tenants" answer ───────
const tenantDbs = keyed((tenant: string) => openDb(`${env.DATABASE_URL}/${tenant}`), { idleTtl: 60_000, capacity: 50 });
export const countUsers = (tenant: string) =>
  recover(
    op<{ errors: KeyedAtCapacity }>("countUsers")(async ({ use, signal }) => {
      await using lease = scope();
      const db = await use(lease.adopt(tenantDbs.get(tenant)));
      const rows = await db.query("select id from users", [], signal);
      return rows.length;
    }),
    { KeyedAtCapacity: () => -1 },
  );

// ── 6. Start together: a gate releases every worker at once ─────────────────────
export async function startTogether(signal: AbortSignal) {
  const go = gate();
  const ready = [1, 2, 3].map(async (n) => {
    await go.wait(signal);
    return n;
  });
  go.open();
  const lift = airlock({ classify: (cause) => new DbError({ cause }) })(() => Promise.all(ready));
  return run(lift);
}

// ── 7. Declared factory inputs, or a whole map typed with `satisfies` (wire.md §6) ──
import { settle } from "./core.js";
import type { Factories, FactoryContext } from "./wire.js";
import { repeat } from "./schedule.js";
interface Cfg { url: string }
declare function loadConfig(): Cfg;
declare function openDbAt(url: string): Db;
const usersRepo = ({ db }: { db: Db }) => ({ count: (signal: AbortSignal) => db.query("select 1", [], signal) });
type AppDeps = { config: Cfg; db: Db; users: ReturnType<typeof usersRepo> };
class ConfigMissing extends NamedError("ConfigMissing")<{ key: string }> {}
export async function composition() {
  await using annotated = wire({
    // a typed build failure (DL-32): declared on the factory's context, raised with `fail`
    config: (_: {}, { fail }: FactoryContext<ConfigMissing>) => (env.DATABASE_URL ? loadConfig() : fail(new ConfigMissing({ key: "DATABASE_URL" }))),
    db: ({ config }: { config: Cfg }) => openDbAt(config.url),
    users: usersRepo,
  });
  await using same = wire({
    config: () => loadConfig(),
    db: ({ config }) => openDbAt(config.url),
    users: ({ db }) => usersRepo({ db }),
  } satisfies Factories<AppDeps>);
  const a = await run(annotated); // Result<…, ConfigMissing>
  const b = await run(same);
  if (a.kind === "failure") return `missing ${a.error.name}`;
  return a.kind === "ok" && b.kind === "ok" ? [a.value.users, b.value.users] : undefined;
}

// ── 8. A value refreshed in the background (wire.md §6, S-wire-15) ───────────────
class FlagsUnavailable extends NamedError("FlagsUnavailable")<{ cause: unknown }> {}
declare function fetchFlags(): Promise<Record<string, boolean>>;
export const withFlags = op<{ errors: FlagsUnavailable }>("withFlags")(async ({ use }) =>
  use(
    scope(async (group) => {
      // a lazy handle is an op (DL-61); its build declares a typed failure through FactoryContext
      const flags = lazy(({ fail }: FactoryContext<FlagsUnavailable>) => fetchFlags().catch((cause) => fail(new FlagsUnavailable({ cause }))));
      group.spawn(repeat(settle(flags.refresh), { delay: 60_000 })); // a failed refresh keeps the last good value
      return use(flags); // the current value; the first use builds it
    }, { onExit: "abort" }), // the refresher never ends by itself: the scope aborts it when the body returns (DL-28)
  ),
);

// ── 9. Cleanup for a value without Symbol.asyncDispose (wire.md §6, Q-API-wire-03) ─
declare class Kysely<DB> { constructor(config: { dialect: unknown }); destroy(): Promise<void>; readonly db?: DB }
declare const dialect: unknown;
export const kyselyRoot = () =>
  wire({
    db: () => {
      const k = new Kysely<{ users: { id: string } }>({ dialect });
      return Object.assign(k, { [Symbol.asyncDispose]: () => k.destroy() });
    },
  });
