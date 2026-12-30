/**
 * @better-effect/recipe-kysely — public type surface (API spec, phase 2 step 2; prose in
 * recipe-kysely.md, shared contract in recipe-sql-common.md).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/recipe-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-04 SQL transaction (Kysely; Drizzle), `airlocks/sql.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended answer
 * from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is NOT decided.
 * Package existence and its helpers: ⚑ D-14 / Q-C29-01 (user-owned; recommended: integration helpers).
 * Helper behaviour and classifier: ⚑ D-57 / Q-C29-02.
 * Clean room (ST-46): written from the better-effect design docs and the behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * Verified against kysely@0.29.9 (MIT) type declarations: `Kysely`, `Transaction`,
 * `ControlledTransaction`, `IsolationLevel`, `ConnectionBuilder.execute(cb, { signal })`,
 * query `execute({ signal })`.
 *
 * Runtime exports: 11 (`transaction`, `query`, `toDbFailure` and the eight failure
 * classes; proposed budget 12, Q-API-schedule-04; D-57 with DL-234 gives three functions and eight classes,
 * `isTransient` was dropped 1 Dec, DL-92; core exports its own, DL-169). Type-only exports: 8.
 */
import type { IsolationLevel as KyselyIsolationLevel, Kysely } from "kysely";
import type { Op } from "./core.js";
import type { DbFailure } from "./recipe-sql-common.js";

export {
  ConnectionFailed,
  CommitOutcomeUnknown,
  Deadlock,
  SerializationFailure,
  DbTimeout,
  UniqueViolation,
  ConstraintViolation,
  DbError,
  toDbFailure,
} from "./recipe-sql-common.js";
export type {
  DbFailure,
  TransientDbFailure,
  DbFailureFields,
  ConstraintFields,
  DbFailureJson,
} from "./recipe-sql-common.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Deps
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The dep the helpers read: `deps.db`, a Kysely instance built once in `wire`
 * (`db: () => new Kysely<DB>({ dialect })`, disposed with `db.destroy()`).
 * Inside `transaction` the same key holds the transaction (a Kysely `Transaction<DB>`,
 * which is a `Kysely<DB>`), so every op written against `KyselyDeps<DB>` runs inside or
 * outside a transaction unchanged. The dep key is fixed: `db` (⚑ Q-API-sql-07).
 */
export type KyselyDeps<DB> = { readonly db: Kysely<DB> };

/** Constraint for "any deps object that carries a Kysely instance as `db`". */
export type AnyKyselyDeps = { readonly db: Kysely<any> };

// ─────────────────────────────────────────────────────────────────────────────
// 2. transaction
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Options of the outermost `transaction` (⚑ Q-B-misc02-08). Kysely's own isolation levels,
 * which add `'snapshot'` (SQL Server) to the four shared ones; Kysely validates the pair and an
 * invalid one is a defect. A nested call that passes options is a defect (`TypeError`).
 */
export interface KyselyTransactionOptions {
  readonly isolation?: KyselyIsolationLevel;
  /** `true` sets access mode `'read only'`. */
  readonly readOnly?: boolean;
}

/**
 * Runs `body` inside a database transaction and returns an op (S-sql-01 … S-sql-15).
 *
 * - Outermost call (`deps.db` is not a transaction of this integration): takes a connection
 *   (waiting for the pool honours the run's signal, S-kysely-02), BEGIN with `options`, runs
 *   `body` with `{ ...deps, db: trx }`, COMMIT once, releases the connection, then settles with
 *   the body's value. The caller's deps object is never modified.
 * - Nested call (`deps.db` is a transaction handle of this integration): a savepoint on the same
 *   connection; nested calls inside one parent run one at a time (S-sql-07, S-sql-09).
 * - Typed failure of the body: ROLLBACK (or ROLLBACK TO SAVEPOINT), the same failure object.
 *   Defect: rollback, the same thrown value. Abort: rollback, `aborted`.
 * - Only the runner reports connection loss after COMMIT was sent as `CommitOutcomeUnknown`.
 *   It keeps the raw driver `code` and never retries that failure (DL-234). BEGIN, SAVEPOINT
 *   and other COMMIT failures use `toDbFailure(cause)`. A failing
 *   rollback or release is a defect that keeps the earlier ending in `errors`.
 * - The handle is guarded: once its transaction or savepoint has ended, any statement through it
 *   throws (defect) and never reaches the connection (⚑ Q-B-misc02-07, S-sql-11).
 * - Re-runnable: each run of the returned op is a new transaction, so
 *   `retry(transaction(body), { times: 3, retryOnError: ["Deadlock", "SerializationFailure"] })` retries the whole unit.
 * - No after-commit hook: code after `await use(transaction(body))` runs only after COMMIT and
 *   connection release (⚑ Q-C29-01, B-transaction-misc02-13).
 */
export declare function transaction<A, E, R extends AnyKyselyDeps>(
  body: Op<A, E, R>,
  options?: KyselyTransactionOptions,
): NoInfer<Op<A, E | DbFailure, R>>;

// ─────────────────────────────────────────────────────────────────────────────
// 3. query
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Lifts one builder call into an op that reads `deps.db` (S-sql-16, S-sql-17).
 *
 *     const user = await use(query((db, signal) =>
 *       db.selectFrom("users").selectAll().where("id", "=", id).executeTakeFirst({ signal })));
 *
 * - `run(deps.db, signal)` is called once per run of the op, with the run's own signal; pass it
 *   to `execute({ signal })` (Kysely 0.29: `inflightQueryAbortStrategy` stays the app's choice).
 * - Resolution → `ok`. A rejection or a synchronous throw → `toDbFailure(cause)`.
 * - The run's signal aborts while `run` is pending: settles `aborted` at once; the late result is
 *   ignored (⚑ D-61 / Q-B-coreconc01-10).
 * - Inside `transaction`, `deps.db` is the transaction, so the statement joins it. A stale
 *   handle is a defect before `run` is called.
 * - `DB` is inferred from the enclosing `use` (the body's declared deps), so table and column
 *   names are checked. A standalone `const q = query(...)` has no such context: annotate `db`
 *   (`(db: Kysely<DB>, signal) => …`) or the callback sees `Kysely<any>` (⚑ Q-API-sql-12).
 */
export declare function query<A, DB = any>(
  run: (db: Kysely<DB>, signal: AbortSignal) => PromiseLike<A>,
): Op<A, DbFailure, KyselyDeps<DB>>;
