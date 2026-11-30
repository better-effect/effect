/**
 * Shared SQL adapter contract — declarations common to `@better-effect/adapter-kysely` and
 * `@better-effect/adapter-drizzle` (API spec, phase 2 step 2; prose in adapter-sql-common.md).
 *
 * Superseded by DL-05 → recipe (29 Nov 2026): no `@better-effect/adapter-*` package ships.
 * These declarations are the draft of a user-owned recipe: R-01 Postgres classifier, `airlocks/pg.ts`, R-02 MySQL classifier, `airlocks/mysql.ts`, R-03 SQLite classifier, `airlocks/sqlite.ts`
 * (phase3/recipes-plan.md §2). They still type-check against core after the propagation pass
 * (DL-27, DL-28, DL-29, DL-32).
 *
 * Status: specification, not an implementation. Every place marked ⚑ uses a recommended answer
 * from R5 (reconcile/R5-decision-list.md) or a behaviour-batch assumption that is NOT decided.
 * Clean room (ST-46): written from the better-effect design docs and the behaviour spec only.
 * Erasable syntax only (C-09): ambient declarations, no enums, no namespaces.
 *
 * This file is not a published package. Each adapter re-exports these names from its own entry
 * point and bundles its own copy (⚑ Q-API-sql-01): match failures by `name`, never by
 * `instanceof` across the two adapters (same rule as `ParseError`, schema.d.ts).
 *
 * Runtime exports defined here (re-exported by each adapter): 9 — the seven failure classes,
 * `toDbFailure`, `isTransient`. Type-only: 8 (`DbFailureFields`, `ConstraintFields`,
 * `DbFailureJson`, `DbFailure`, `TransientDbFailure`, `MaybeTagged`, `IsolationLevel`,
 * `TransactionOptions`).
 */
import type { TaggedError } from "./core.js";

// ─────────────────────────────────────────────────────────────────────────────
// 1. Failure classes: seven flat tags (⚑ D-57 / Q-C29-02)
// ─────────────────────────────────────────────────────────────────────────────

/** Fields every database failure is built from. */
export interface DbFailureFields {
  /**
   * The driver's own error, same object (B-toDbFailure-misc02-02). When the query builder
   * wrapped it (drizzle-orm `DrizzleQueryError`), this is the wrapped driver error, not the
   * wrapper (⚑ Q-API-sql-02).
   */
  readonly cause: unknown;
  /** The driver message when it is a non-empty string; otherwise the tag. */
  readonly message?: string;
  /**
   * The driver code that decided the tag, as text: SQLSTATE (`"23505"`), MySQL code name
   * (`"ER_DUP_ENTRY"`), SQLite name or number (`"SQLITE_CONSTRAINT_UNIQUE"`, `"2067"`), SQL
   * Server error number (`"2627"`), or a Node.js socket code (`"ECONNREFUSED"`). Absent for the
   * catch-all when the cause had no code (⚑ Q-API-sql-05).
   */
  readonly code?: string;
}

/** Fields of the two constraint tags. */
export interface ConstraintFields extends DbFailureFields {
  /**
   * Name of the violated constraint or index when the driver gives it (pg `constraint`,
   * SQLite field or message, MySQL key name from the message). Blank names are dropped:
   * `undefined`, never a placeholder text (⚑ Q-B-misc02-10).
   */
  readonly constraint?: string;
}

/**
 * Wire form of a database failure (`toJSON`): plain data, no `cause`, no stack
 * (⚑ D-24 / Q-C11-09; Q-API-sql-05). The driver error never crosses a process boundary.
 */
export type DbFailureJson<Tag extends string> = {
  readonly name: Tag;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
};

/**
 * The connection could not be opened, was lost, or the server refused or dropped it
 * (socket errors, SQLSTATE class 08, server shutdown, too many connections, pool connect
 * timeout). Transient. A loss during COMMIT leaves the outcome unknown (S-sql-05, Q-API-sql-15).
 */
export declare class ConnectionFailed extends Error implements TaggedError<"ConnectionFailed"> {
  constructor(fields: DbFailureFields);
  readonly name: "ConnectionFailed";
  /** Safe to repeat (DL-54): an airlock may list this class in `transient`. */
  readonly transient: true;
  readonly cause: unknown;
  readonly code?: string;
  toJSON(): DbFailureJson<"ConnectionFailed">;
}

/** The database chose this transaction as a deadlock victim (pg 40P01, MySQL 1213, SQL Server 1205). Transient. */
export declare class Deadlock extends Error implements TaggedError<"Deadlock"> {
  constructor(fields: DbFailureFields);
  readonly name: "Deadlock";
  /** Safe to repeat (DL-54): an airlock may list this class in `transient`. Only on the airlock around the whole transaction, never on a statement-level one. */
  readonly transient: true;
  readonly cause: unknown;
  readonly code?: string;
  toJSON(): DbFailureJson<"Deadlock">;
}

/** A serializable or snapshot transaction could not be serialised (SQLSTATE 40001). Retry the whole transaction. Transient. */
export declare class SerializationFailure extends Error implements TaggedError<"SerializationFailure"> {
  constructor(fields: DbFailureFields);
  readonly name: "SerializationFailure";
  /** Safe to repeat (DL-54): an airlock may list this class in `transient`. Only on the airlock around the whole transaction, never on a statement-level one. */
  readonly transient: true;
  readonly cause: unknown;
  readonly code?: string;
  toJSON(): DbFailureJson<"SerializationFailure">;
}

/**
 * A server-side or driver-side time limit ended the statement or a lock wait (statement
 * timeout, lock timeout, SQLite busy or locked). Not the core `Timeout` of `timeout(op, ms)`,
 * which stays a separate tag (⚑ D-03). Transient.
 */
export declare class DbTimeout extends Error implements TaggedError<"DbTimeout"> {
  constructor(fields: DbFailureFields);
  readonly name: "DbTimeout";
  /** Safe to repeat (DL-54): an airlock may list this class in `transient`. */
  readonly transient: true;
  readonly cause: unknown;
  readonly code?: string;
  toJSON(): DbFailureJson<"DbTimeout">;
}

/** A unique or primary-key constraint rejected the write. Not transient. */
export declare class UniqueViolation extends Error implements TaggedError<"UniqueViolation"> {
  constructor(fields: ConstraintFields);
  readonly name: "UniqueViolation";
  readonly cause: unknown;
  readonly code?: string;
  readonly constraint?: string;
  toJSON(): DbFailureJson<"UniqueViolation">;
}

/** Any other integrity constraint rejected the write: foreign key, not null, check, exclusion. Not transient. */
export declare class ConstraintViolation extends Error implements TaggedError<"ConstraintViolation"> {
  constructor(fields: ConstraintFields);
  readonly name: "ConstraintViolation";
  readonly cause: unknown;
  readonly code?: string;
  readonly constraint?: string;
  toJSON(): DbFailureJson<"ConstraintViolation">;
}

/**
 * Catch-all: every rejection the classifier does not place in another tag (syntax,
 * permission, authentication, data errors, unknown codes, non-driver errors).
 * Not transient.
 */
export declare class DbError extends Error implements TaggedError<"DbError"> {
  constructor(fields: DbFailureFields);
  readonly name: "DbError";
  readonly cause: unknown;
  readonly code?: string;
  toJSON(): DbFailureJson<"DbError">;
}

/** The flat union every adapter op can fail with (C20 convention: no wrapper, no reason field). */
export type DbFailure =
  | ConnectionFailed
  | Deadlock
  | SerializationFailure
  | DbTimeout
  | UniqueViolation
  | ConstraintViolation
  | DbError;

/** The four tags `isTransient` accepts. */
export type TransientDbFailure = ConnectionFailed | Deadlock | SerializationFailure | DbTimeout;

// ─────────────────────────────────────────────────────────────────────────────
// 2. Classifier and predicate
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Turns a rejection from a driver or query builder into exactly one `DbFailure`
 * (tables in adapter-sql-common.md §5; ⚑ D-57 / Q-C29-02, Q-API-sql-04).
 *
 * - Never throws, never returns `undefined`; unknown input gives `DbError` with that input as `cause`.
 * - Reads only own data fields (`code`, `errno`, `errcode`, `rawCode`, `extendedCode`, `number`,
 *   `sqlState`, `constraint`, `message`); calls no method of the cause and never mutates it.
 * - Unwraps the drizzle-orm query wrapper (`DrizzleQueryError`) once, so `cause` is the
 *   driver's error and the query text with its parameters is not copied (⚑ Q-API-sql-02).
 * - An abort reason is not a database failure: `query` and `transaction` never call this
 *   for a run whose signal aborted (S-sql-04, S-sql-16).
 */
export declare function toDbFailure(cause: unknown): DbFailure;

/**
 * What `isTransient` accepts: any object that may carry a `name` (every `Tagged` failure, a
 * decoded wire object). A weak type on purpose: a value type with no `name` (a row, a number, a
 * `Response`) is rejected by the compiler, so `retryIf: isTransient` does not type-check
 * (⚑ Q-API-sql-11). For a caught `unknown`, classify first: `isTransient(toDbFailure(e))`.
 */
export type MaybeTagged = { readonly name?: unknown };

/**
 * True for `ConnectionFailed`, `Deadlock`, `SerializationFailure` and `DbTimeout`, false for
 * every other value. Reads `name` only, so it works on a failure from another adapter copy and
 * on a decoded wire object (B-toDbFailure-misc02-08).
 *
 * It is an error predicate: pass it as `retryOnError`, never as `retryIf` (`retryIf` sees
 * successful values; schedule.d.ts). ⚑ Q-B-misc02-11.
 *
 *     retry(transaction(transfer(t)), { times: 3, retryOnError: isTransient })
 */
export declare function isTransient(failure: MaybeTagged): failure is TransientDbFailure;

// ─────────────────────────────────────────────────────────────────────────────
// 3. Transaction options shared by both adapters
// ─────────────────────────────────────────────────────────────────────────────

/** Isolation levels both builders accept on every dialect that supports them. */
export type IsolationLevel = "read uncommitted" | "read committed" | "repeatable read" | "serializable";

/**
 * Options of the outermost `transaction` (⚑ Q-B-misc02-08). A nested call (savepoint) that
 * passes any option is a defect (`TypeError`), never a silent ignore. An option the dialect
 * cannot honour (for example `readOnly` on SQLite) is a defect too.
 */
export interface TransactionOptions {
  /** Isolation level of the transaction. Absent: the database default, plain BEGIN. */
  readonly isolation?: IsolationLevel;
  /** `true`: a read-only transaction (pg, MySQL). Absent: plain BEGIN. */
  readonly readOnly?: boolean;
}
