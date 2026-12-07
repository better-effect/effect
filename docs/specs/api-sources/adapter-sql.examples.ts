// Examples of @better-effect/adapter-kysely and @better-effect/adapter-drizzle (adapter-kysely.md §6,
// adapter-drizzle.md §6), compiled with the declarations. Nothing here runs.
// In the docs the imports read "@better-effect/core", "@better-effect/adapter-kysely",
// "@better-effect/adapter-drizzle", "@better-effect/schedule", "@better-effect/schema",
// "@better-effect/opentelemetry", "@better-effect/sync", "@better-effect/wire", "valibot", "kysely",
// "drizzle-orm", "pg". Erasable syntax only.
import { Kysely, PostgresDialect, type Generated } from "kysely";
import { Pool } from "pg";
import * as z from 'zod/mini';
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { pgTable, serial, text, integer } from "drizzle-orm/pg-core";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { sqliteTable, integer as sqliteInteger, text as sqliteText } from "drizzle-orm/sqlite-core";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { ResultSet } from "@libsql/client";
import { eq, sql } from "drizzle-orm";

import { NamedError, op, recover, run, scope, settle } from "./core.js";
import { retry } from "./schedule.js";
import { decode, type ParseError } from "./schema.js";
import { topic } from "./sync.js";
import { wire, keyed } from "./wire.js";
import { traced } from "./otel.js";
import * as K from "./adapter-kysely.js";
import * as D from "./adapter-drizzle.js";

declare const env: { DATABASE_URL: string };

// ═════════════════════════════════════════════════════════════════════════════
// Kysely
// ═════════════════════════════════════════════════════════════════════════════
interface DB {
  users: { id: Generated<number>; email: string; created_at: Generated<Date> };
  accounts: { id: string; balance: number };
  audit: { id: Generated<number>; note: string };
}
type Db = Kysely<DB>;

// ── K1. Wiring and a lookup with decoded rows ────────────────────────────────
// `Kysely` is AsyncDisposable (0.29), so `wire` ends the pool on dispose.
export const buildDeps = () => wire({ db: () => new Kysely<DB>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: env.DATABASE_URL, max: 10 }) }) }) });

const UserRow = z.object({ id: z.number(), email: z.email(), created_at: z.date() });
class NotFound extends NamedError("NotFound")<{ id: number }> {}

export const getUser = (id: number) =>
  op<{ errors: K.DbFailure | NotFound | ParseError; deps: { db: Db } }>("getUser")(async ({ use, fail }) => {
    const row = await use(K.query((db, signal) => db.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst({ signal })));
    if (row === undefined) return fail(new NotFound({ id }));
    return use(decode(UserRow)(row));
  });

// ── K2. A transfer: one transaction, retried as a whole on transient failures, traced ──
class InsufficientFunds extends NamedError("InsufficientFunds")<{ account: string }> {}
type Transfer = { from: string; to: string; amount: number };

const moveMoney = (t: Transfer) =>
  op<{ errors: K.DbFailure | InsufficientFunds; deps: { db: Db } }>("moveMoney")(async ({ use, fail }) => {
    const from = await use(K.query((db, signal) =>
      db.updateTable("accounts").set((eb) => ({ balance: eb("balance", "-", t.amount) })).where("id", "=", t.from).returning("balance").executeTakeFirstOrThrow({ signal })));
    if (from.balance < 0) return fail(new InsufficientFunds({ account: t.from })); // ROLLBACK, same failure
    await use(K.query((db, signal) =>
      db.updateTable("accounts").set((eb) => ({ balance: eb("balance", "+", t.amount) })).where("id", "=", t.to).execute({ signal })));
  });

// Written inline: retry and traced infer from an inline generic op (consistency pass, 29 Nov; was Q-API-sql-14).
export const transfer = (t: Transfer) =>
  traced("accounts.transfer", retry(K.transaction(moveMoney(t), { isolation: "serializable" }), { times: 3, retryOnError: ["Deadlock", "SerializationFailure"] }));

// ── K3. A unique violation becomes a domain failure; an optional savepoint never fails the outer ──
class EmailTaken extends NamedError("EmailTaken")<{ email: string }> {}

const insertUser = (email: string) =>
  op<{ errors: K.DbFailure; deps: { db: Db } }>("insertUser")(async ({ use }) =>
    use(K.query((db, signal) => db.insertInto("users").values({ email }).returning("id").executeTakeFirstOrThrow({ signal }))));

const writeAudit = (note: string) =>
  op<{ errors: K.DbFailure; deps: { db: Db } }>("writeAudit")(async ({ use }) => {
    await use(K.query((db, signal) => db.insertInto("audit").values({ note }).execute({ signal })));
  });

export const signUp = (email: string) =>
  K.transaction(
    op<{ errors: K.DbFailure | EmailTaken; deps: { db: Db } }>("signUp")(async ({ use }) => {
      const created = await use(recover(insertUser(email), { UniqueViolation: () => op<{ errors: EmailTaken }>("UniqueViolation")(async ({ fail }) => fail(new EmailTaken({ email }))) }));
      // Nested transaction = savepoint. Its failure rolls back only the savepoint.
      const audit = await use(settle(K.transaction(writeAudit(`signup ${created.id}`))));
      if (audit.kind !== "ok") console.warn("audit skipped", audit.kind);
      return created.id;
    }),
  );

// ── K4. After-commit work is the next line; invalidation keys are returned, then published ──
const invalidations = topic<string>({ capacity: 1_000, overflow: "drop" });

export const renameUser = (id: number, email: string) =>
  op<{ errors: K.DbFailure; deps: { db: Db } }>("renameUser")(async ({ use }) => {
    const keys = await use(K.transaction(
      op<{ errors: K.DbFailure; deps: { db: Db } }>("keys")(async ({ use }) => {
        await use(K.query((db, signal) => db.updateTable("users").set({ email }).where("id", "=", id).execute({ signal })));
        return [`user:${id}`];
      }),
    ));
    for (const key of keys) invalidations.tryPublish(key); // only after COMMIT and release
  });

// ── K5. A database per tenant through `keyed`; `run` reports the four kinds ────
const tenants = keyed((tenant: string) => new Kysely<DB>({ dialect: new PostgresDialect({ pool: new Pool({ connectionString: `${env.DATABASE_URL}/${tenant}`, max: 2 }) }) }), { idleTtl: 60_000 });

export async function handleRequest(tenant: string, id: number, signal: AbortSignal): Promise<Response> {
  await using lease = scope();
  const leased = await run(lease.adopt(tenants.get(tenant)), {}, { signal });
  if (leased.kind !== "ok") return new Response("busy", { status: 503 });
  const outcome = await run(getUser(id), { db: leased.value }, { signal });
  switch (outcome.kind) {
    case "ok":
      return Response.json(outcome.value);
    case "failure":
      return outcome.error.name === "NotFound" ? new Response(null, { status: 404 }) : new Response(null, { status: 503 });
    case "defect":
    case "aborted":
      return new Response(null, { status: 500 });
  }
}

// ── K6. Database failures on the wire: plain data, checked on the way in (D-24) ──
const DbFailureWire = z.discriminatedUnion("name", [
  z.object({ name: z.enum(["ConnectionFailed", "Deadlock", "SerializationFailure", "DbTimeout", "DbError"]), message: z.string(), code: z.optional(z.string()) }),
  z.object({ name: z.enum(["UniqueViolation", "ConstraintViolation"]), message: z.string(), code: z.optional(z.string()), constraint: z.optional(z.string()) }),
]);
export const readRemoteFailure = (body: unknown) =>
  op<{ errors: ParseError }>("readRemoteFailure")(async ({ use }) => {
    const failure = await use(decode(DbFailureWire)(body));
    return { failure, retryable: failure.name === "Deadlock" || failure.name === "SerializationFailure" }; // classes, not a predicate (DL-92)
  });

// ═════════════════════════════════════════════════════════════════════════════
// Drizzle
// ═════════════════════════════════════════════════════════════════════════════
const users = pgTable("users", { id: serial("id").primaryKey(), email: text("email").notNull() });
const accounts = pgTable("accounts", { id: text("id").primaryKey(), balance: integer("balance").notNull() });
const schema = { users, accounts };
type PgDb = NodePgDatabase<typeof schema>; // a transaction object satisfies it; `drizzle(...)`'s `$client` is not declared

// ── D1. Wiring and a lookup ──────────────────────────────────────────────────
export const buildDrizzleDeps = () =>
  wire({
    pool: () => {
      const pool = new Pool({ connectionString: env.DATABASE_URL, max: 10 });
      return Object.assign(pool, { [Symbol.asyncDispose]: () => pool.end() }); // `pg` Pool is not AsyncDisposable itself
    },
    db: ({ pool }: { pool: Pool }): PgDb => drizzle({ client: pool, schema }),
  });

export const dGetUser = (id: number) =>
  op<{ errors: D.DbFailure | NotFound; deps: { db: PgDb } }>("dGetUser")(async ({ use, fail }) => {
    const [row] = await use(D.query((db) => db.select().from(users).where(eq(users.id, id)).limit(1)));
    return row ?? fail(new NotFound({ id }));
  });

// ── D2. The same transfer with Drizzle ───────────────────────────────────────
// `Transfer` and `InsufficientFunds` as in the Kysely example K2.
const dMoveMoney = (t: Transfer) =>
  op<{ errors: D.DbFailure | InsufficientFunds; deps: { db: PgDb } }>("dMoveMoney")(async ({ use, fail }) => {
    const [from] = await use(D.query((db) =>
      db.update(accounts).set({ balance: sql`${accounts.balance} - ${t.amount}` }).where(eq(accounts.id, t.from)).returning({ balance: accounts.balance })));
    if (from === undefined || from.balance < 0) return fail(new InsufficientFunds({ account: t.from }));
    await use(D.query((db) => db.update(accounts).set({ balance: sql`${accounts.balance} + ${t.amount}` }).where(eq(accounts.id, t.to))));
  });

export const dTransfer = (t: Transfer) => {
  const unit = D.transaction(dMoveMoney(t), { isolation: "serializable" });
  return traced("accounts.transfer", retry(unit, { times: 3, retryOnError: ["Deadlock", "SerializationFailure"] }));
};

// ── D3. libSQL: declare the base type; take the write lock at BEGIN ──────────
const notes = sqliteTable("notes", { id: sqliteInteger("id").primaryKey(), body: sqliteText("body").notNull() });
type LibsqlDb = BaseSQLiteDatabase<"async", ResultSet, { notes: typeof notes }>;

export const addNote = (body: string) =>
  D.transaction(
    op<{ errors: D.DbFailure; deps: { db: LibsqlDb } }>("addNote")(async ({ use }) => {
      await use(D.query((db) => db.insert(notes).values({ body })));
    }),
    { behavior: "immediate" },
  );

// ── D4. D1 has no interactive transactions: the atomic form is one batch ────
type D1Db = DrizzleD1Database<{ notes: typeof notes }>;
export const addTwoNotes = (a: string, b: string) =>
  op<{ errors: D.DbFailure; deps: { db: D1Db } }>("addTwoNotes")(async ({ use }) => {
    await use(D.query((db) => db.batch([db.insert(notes).values({ body: a }), db.insert(notes).values({ body: b })])));
  });
