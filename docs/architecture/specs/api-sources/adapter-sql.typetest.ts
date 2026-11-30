// Compile-time fixtures for @better-effect/adapter-kysely and @better-effect/adapter-drizzle
// (adapter-kysely.md, adapter-drizzle.md, adapter-sql-common.md). Nothing here runs.
// Real third-party declarations: kysely@0.29.9, drizzle-orm@0.45.4, @types/pg@8.23.1,
// @libsql/client@0.18.0, @types/better-sqlite3@9.6.0, mysql2@3.24.6 (scratch install, see §10).
// Type-check: phase2/scripts/api-sql/tc/tsconfig.json (paths point at the scratch install).
import type { Generated, Kysely } from "kysely";
import type { PgDatabase } from "drizzle-orm/pg-core";
import { pgTable, serial, text } from "drizzle-orm/pg-core";
import type { MySqlDatabase } from "drizzle-orm/mysql-core";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { sqliteTable, integer, text as sqliteText } from "drizzle-orm/sqlite-core";
import type { NodePgDatabase, NodePgQueryResultHKT } from "drizzle-orm/node-postgres";
import type { MySql2Database, MySql2PreparedQueryHKT, MySql2QueryResultHKT } from "drizzle-orm/mysql2";
import type { LibSQLDatabase } from "drizzle-orm/libsql";
import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import type { ResultSet } from "@libsql/client";
import { eq } from "drizzle-orm";

import { Tagged, op, recover, type Op } from "./core.js";
import { retry } from "./schedule.js";
import * as K from "./adapter-kysely.js";
import * as D from "./adapter-drizzle.js";

type Equal<X, Y> = (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2 ? true : false;
declare function expectType<T extends true>(): void;

// ── Kysely ───────────────────────────────────────────────────────────────────
interface DB {
  users: { id: Generated<number>; email: string };
}
type KDb = Kysely<DB>;
type User = { id: number; email: string };
class NotFound extends Tagged("NotFound")<{ id: number }> {}
class EmailTaken extends Tagged("EmailTaken")<{ email: string }> {}

// K1. `query` infers DB from the enclosing `use`: rows are typed, unknown tables are errors.
export const kGetUser = (id: number) =>
  op<{ errors: K.DbFailure | NotFound; deps: { db: KDb } }>("kGetUser")(async ({ use, fail }) => {
    const row = await use(K.query((db, signal) => db.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst({ signal })));
    expectType<Equal<typeof row, User | undefined>>();
    if (row === undefined) return fail(new NotFound({ id }));
    return row;
  });
export const kBadTable = op<{ errors: K.DbFailure; deps: { db: KDb } }>("kBadTable")(async ({ use }) =>
  // @ts-expect-error K1: "nope" is not a table of DB
  use(K.query((db, signal) => db.selectFrom("nope").selectAll().execute({ signal }))),
);

// K2. `query` standalone: the op's deps carry the builder type; a failure is exactly DbFailure.
const kCount = K.query((db: KDb, signal) => db.selectFrom("users").select((eb) => eb.fn.countAll<number>().as("n")).executeTakeFirstOrThrow({ signal }));
expectType<Equal<typeof kCount, Op<{ n: number }, K.DbFailure, K.KyselyDeps<DB>>>>();

// K3. `transaction` keeps the body's value and deps and adds DbFailure to the failures.
const kTx = K.transaction(kGetUser(1), { isolation: "serializable", readOnly: true });
expectType<Equal<typeof kTx, Op<User, K.DbFailure | NotFound, { db: KDb }>>>();
K.transaction(kGetUser(1), { isolation: "snapshot" }); // Kysely's own level list (SQL Server)
// @ts-expect-error K3: not an isolation level
K.transaction(kGetUser(1), { isolation: "chaos" });

// K4. The body must carry a Kysely `db` dep.
declare const mailOnly: Op<void, never, { mailer: { send(to: string): Promise<void> } }>;
// @ts-expect-error K4: no `db` in the body's deps
K.transaction(mailOnly);

// K5. `isTransient` is an error predicate: fine as `retryOnError`, a compile error as `retryIf`.
retry(kTx, { times: 3, retryOnError: K.isTransient });
// @ts-expect-error K5: `retryIf` receives the User value, which has no `name`
retry(kTx, { times: 3, retryIf: K.isTransient });

// K6. `isTransient` narrows; `recover` removes a handled database tag.
declare const someFailure: K.DbFailure | NotFound;
if (K.isTransient(someFailure)) {
  expectType<Equal<typeof someFailure, K.TransientDbFailure>>();
}
const kInsert = (email: string) =>
  op<{ errors: K.DbFailure; deps: { db: KDb } }>("kInsert")(async ({ use }) =>
    use(K.query((db, signal) => db.insertInto("users").values({ email }).returningAll().executeTakeFirstOrThrow({ signal }))),
  );
const kSignUp = (email: string) =>
  recover(kInsert(email), { UniqueViolation: () => op<{ errors: EmailTaken }>("UniqueViolation")(async ({ fail }) => fail(new EmailTaken({ email }))) });
expectType<Equal<ReturnType<typeof kSignUp>, Op<User, Exclude<K.DbFailure, K.UniqueViolation> | EmailTaken, { db: KDb }>>>();

// K7. Failure classes: fields and wire form.
const uv = new K.UniqueViolation({ cause: new Error("dup"), constraint: "users_email_key", code: "23505" });
expectType<Equal<typeof uv.name, "UniqueViolation">>();
expectType<Equal<typeof uv.constraint, string | undefined>>();
const uvJson = uv.toJSON();
expectType<Equal<typeof uvJson, K.DbFailureJson<"UniqueViolation">>>();
// @ts-expect-error K7: `constraint` exists only on the two constraint tags
new K.Deadlock({ cause: 1, constraint: "x" });
const classified: K.DbFailure = K.toDbFailure(new Error("boom"));
void classified;
// @ts-expect-error K7: a caught `unknown` must be classified before `isTransient`
K.isTransient(undefined as unknown);

// ── Drizzle ──────────────────────────────────────────────────────────────────
const users = pgTable("users", { id: serial("id").primaryKey(), email: text("email").notNull() });
const schema = { users };
/** The recommended dep type: the builder base type, which a transaction object also satisfies. */
type PgDb = PgDatabase<NodePgQueryResultHKT, typeof schema>;

// D1. `query` infers the db type from the enclosing `use`.
export const dGetUser = (id: number) =>
  op<{ errors: D.DbFailure | NotFound; deps: { db: PgDb } }>("dGetUser")(async ({ use, fail }) => {
    const rows = await use(D.query((db) => db.select().from(users).where(eq(users.id, id))));
    expectType<Equal<typeof rows, { id: number; email: string }[]>>();
    const first = rows[0];
    if (first === undefined) return fail(new NotFound({ id }));
    return first;
  });

// D2. `transaction` with the base type is admitted and typed like the Kysely one.
const dTx = D.transaction(dGetUser(1), { isolation: "repeatable read", deferrable: false });
expectType<Equal<typeof dTx, Op<{ id: number; email: string }, D.DbFailure | NotFound, { db: PgDb }>>>();

// D3. `NodePgDatabase` is admitted (a transaction object satisfies it); the return type of
// `drizzle(…)`, which adds `$client`, is refused: the transaction object has no `$client`.
declare const withNodePg: Op<number, never, { db: NodePgDatabase<typeof schema> }>;
D.transaction(withNodePg);
declare const withClient: Op<number, never, { db: NodePgDatabase<typeof schema> & { $client: object } }>;
// @ts-expect-error D3: declareDbWithTheBaseType
D.transaction(withClient);
// What `wire` builds still satisfies both dep spellings.
declare const built: NodePgDatabase<typeof schema> & { $client: object };
const asDep: PgDb = built;
const asNodePg: NodePgDatabase<typeof schema> = built;
void asDep;
void asNodePg;

// D4. Synchronous SQLite drivers have no async transactions.
const notes = sqliteTable("notes", { id: integer("id").primaryKey(), body: sqliteText("body").notNull() });
type SyncDb = BaseSQLiteDatabase<"sync", unknown, { notes: typeof notes }>;
declare const withSync: Op<number, never, { db: SyncDb }>;
// @ts-expect-error D4: synchronousDriverHasNoAsyncTransactions
D.transaction(withSync);
declare const withBetterSqlite: Op<number, never, { db: BetterSQLite3Database }>;
// @ts-expect-error D4: same for the concrete better-sqlite3 type
D.transaction(withBetterSqlite);
// …but `query` works with them, returning rows synchronously from `run`.
const syncRows = D.query((db: SyncDb) => db.select().from(notes).all());
expectType<Equal<typeof syncRows, Op<{ id: number; body: string }[], D.DbFailure, D.DrizzleDeps<SyncDb>>>>();

// D5. D1 (and libSQL) declared with their concrete types are refused: `batch` is not on a
// transaction object; D1 has no interactive transactions at all (S-drizzle-02).
declare const withD1: Op<number, never, { db: DrizzleD1Database }>;
// @ts-expect-error D5: declareDbWithTheBaseType
D.transaction(withD1);
declare const withLibsqlConcrete: Op<number, never, { db: LibSQLDatabase }>;
// @ts-expect-error D5: declareDbWithTheBaseType (declare the base type for libSQL)
D.transaction(withLibsqlConcrete);

// D6. libSQL and MySQL base types are admitted.
type LibsqlDb = BaseSQLiteDatabase<"async", ResultSet, Record<string, never>>;
declare const withLibsql: Op<number, never, { db: LibsqlDb }>;
D.transaction(withLibsql, { behavior: "immediate" });
declare const builtLibsql: LibSQLDatabase;
const libsqlDep: LibsqlDb = builtLibsql;
void libsqlDep;
type MyDb = MySqlDatabase<MySql2QueryResultHKT, MySql2PreparedQueryHKT, Record<string, never>>;
declare const withMysql: Op<number, never, { db: MyDb }>;
D.transaction(withMysql, { isolation: "serializable" });
declare const builtMysql: MySql2Database;
const mysqlDep: MyDb = builtMysql;
void mysqlDep;

// D7. Thenable builders are awaited: `query` yields rows, not the builder.
const dAll = D.query((db: PgDb) => db.select().from(users));
expectType<Equal<typeof dAll, Op<{ id: number; email: string }[], D.DbFailure, D.DrizzleDeps<PgDb>>>>();

// D8. Retry spelling, same as Kysely.
retry(dTx, { times: 3, retryOnError: D.isTransient });
// @ts-expect-error D8: `retryIf` receives the row value
retry(dTx, { times: 3, retryIf: D.isTransient });

// D9. Options a nested call or a dialect cannot use are run-time defects, not types; the
// option object itself is checked.
// @ts-expect-error D9: unknown SQLite begin behaviour
D.transaction(withLibsql, { behavior: "lazy" });
