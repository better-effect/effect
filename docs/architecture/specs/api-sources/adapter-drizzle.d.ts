/**
 * @better-effect/adapter-drizzle — public type surface (API spec, phase 2 step 2; prose in
 * adapter-drizzle.md, shared contract in adapter-sql-common.md).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-04 SQL transaction (Kysely; Drizzle), `airlocks/sql.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended answer
 * from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is NOT decided.
 * Package existence and its helpers: ⚑ D-14 / Q-C29-01 (user-owned; recommended: adapter helpers).
 * Helper behaviour, classifier, drivers without interactive transactions: ⚑ D-57 / Q-C29-02, Q-C36-02.
 * Clean room (ST-46): written from the better-effect design docs and the behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Verified against drizzle-orm@0.45.4 (Apache-2.0) type declarations: `PgDatabase`,
 * `PgTransaction`, `PgTransactionConfig`, `MySqlDatabase`, `MySqlTransactionConfig`,
 * `BaseSQLiteDatabase<'sync' | 'async', …>`, `SQLiteTransactionConfig`, `DrizzleQueryError`,
 * `TransactionRollbackError`; drivers `NodePgDatabase`, `MySql2Database`, `LibSQLDatabase`,
 * `BetterSQLite3Database`, `DrizzleSqliteDODatabase`, `DrizzleD1Database`, `NeonHttpDatabase`.
 *
 * Runtime exports: 11 (`transaction`, `query`, `toDbFailure`, `isTransient` and the seven failure
 * classes; proposed budget 12, Q-API-schedule-04). Type-only exports: 12.
 */
import type { PgDatabase } from "drizzle-orm/pg-core";
import type { MySqlDatabase } from "drizzle-orm/mysql-core";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import type { Op } from "./core.js";
import type { DbFailure, TransactionOptions } from "./adapter-sql-common.js";

export {
  ConnectionFailed,
  Deadlock,
  SerializationFailure,
  DbTimeout,
  UniqueViolation,
  ConstraintViolation,
  DbError,
  toDbFailure,
  isTransient,
} from "./adapter-sql-common.js";
export type {
  DbFailure,
  TransientDbFailure,
  DbFailureFields,
  ConstraintFields,
  DbFailureJson,
  MaybeTagged,
  IsolationLevel,
  TransactionOptions,
} from "./adapter-sql-common.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Deps
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Any Drizzle database object `query` can run against: Postgres, MySQL and SQLite families,
 * synchronous SQLite drivers included.
 */
export type DrizzleDb =
  | PgDatabase<any, any, any>
  | MySqlDatabase<any, any, any, any>
  | BaseSQLiteDatabase<"sync" | "async", any, any, any>;

/** The dep the helpers read: `deps.db`. The dep key is fixed: `db` (⚑ Q-API-sql-07). */
export type DrizzleDeps<Db extends DrizzleDb> = { readonly db: Db };

/**
 * Compile-time admission of `transaction` (⚑ Q-C36-02, Q-API-sql-08). Empty (accepted) when a
 * transaction object of the same builder also satisfies the declared `db` type, so the body
 * sees exactly what its type says: `NodePgDatabase<typeof schema>` or
 * `PgDatabase<NodePgQueryResultHKT, typeof schema>`, `MySql2Database<…>` / `MySqlDatabase<…>`,
 * `BaseSQLiteDatabase<'async', ResultSet, …>`. Otherwise one extra required argument whose name
 * says why:
 *
 * - `synchronousDriverHasNoAsyncTransactions`: a synchronous SQLite driver (better-sqlite3,
 *   bun:sqlite, Durable Object SQLite, op-sqlite, expo-sqlite).
 * - `declareDbWithTheBaseType`: the type has members a transaction object lacks: `$client` (the
 *   return type of `drizzle(…)`) or `batch` (`LibSQLDatabase`, `DrizzleD1Database`,
 *   `NeonHttpDatabase`). For libSQL, declare `BaseSQLiteDatabase<'async', ResultSet, typeof schema>`.
 *   D1 and Neon HTTP have no interactive transactions at all; declared through a base type they
 *   are refused at run time with a defect (S-drizzle-02).
 */
export type TransactionAdmission<Db> = Db extends BaseSQLiteDatabase<"sync", any, any, any>
  ? [synchronousDriverHasNoAsyncTransactions: never]
  : Db extends { readonly $client: unknown } | { readonly batch: unknown }
    ? [declareDbWithTheBaseType: never]
    : [];

// ─────────────────────────────────────────────────────────────────────────────
// 2. transaction
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Options of the outermost `transaction` (⚑ Q-B-misc02-08): the two shared options plus the
 * dialect extras Drizzle accepts. An option the dialect of `deps.db` does not support is a defect
 * (`TypeError`), as is any option on a nested call.
 */
export interface DrizzleTransactionOptions extends TransactionOptions {
  /** Postgres only: `deferrable` (meaningful with `serializable` and `readOnly`). */
  readonly deferrable?: boolean;
  /** SQLite only: how BEGIN takes its locks. `'immediate'` avoids busy upgrades for writers. */
  readonly behavior?: "deferred" | "immediate" | "exclusive";
}

/**
 * Runs `body` inside a database transaction and returns an op (S-sql-01 … S-sql-15).
 * Same contract as the Kysely adapter; Drizzle specifics are S-drizzle-01 … S-drizzle-07:
 *
 * - Built on the builder's own `db.transaction(cb, config)`; a nested call uses the handle's
 *   own `transaction(cb)`, which Drizzle runs as a savepoint.
 * - Drizzle takes no signal while it waits for a pooled connection: the op races the wait
 *   against the run's signal, settles `aborted` at once, and a connection that arrives later is
 *   rolled back and released without running the body (⚑ Q-B-misc02-06).
 * - The body ends the transaction with `fail(e)`, never with the handle's `rollback()` (that is a
 *   defect).
 * - The handle is guarded at the session level: a statement after the end throws (defect)
 *   instead of running on a connection another caller may now hold (⚑ Q-B-misc02-07).
 */
export declare function transaction<A, E, R extends DrizzleDeps<DrizzleDb>>(
  body: Op<A, E, R>,
  options?: DrizzleTransactionOptions,
  ...admission: TransactionAdmission<R["db"]>
): Op<A, E | DbFailure, R>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. query
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lifts one builder call into an op that reads `deps.db` (S-sql-16, S-sql-17, S-drizzle-06).
 *
 *     const user = await use(query((db) => db.select().from(users).where(eq(users.id, id))));
 *
 * - `run(deps.db, signal)` is called once per run. Drizzle queries take no signal; `signal` is
 *   passed for code that can use it. A synchronous driver may return the rows directly.
 * - Resolution or a returned value → `ok`. A rejection or a synchronous throw →
 *   `toDbFailure(cause)` (a `DrizzleQueryError` is unwrapped to the driver error).
 * - The run's signal aborts while `run` is pending: settles `aborted` at once; the statement may
 *   still finish on the server; its result is ignored (⚑ D-61 / Q-B-coreconc01-10).
 * - Works with every driver, including those without interactive transactions (`db.batch([...])`
 *   inside `run` is the atomic form there, ⚑ Q-C36-02).
 */
export declare function query<A, Db extends DrizzleDb = DrizzleDb>(
  run: (db: Db, signal: AbortSignal) => PromiseLike<A> | A,
): Op<A, DbFailure, DrizzleDeps<Db>>;
