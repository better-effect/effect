import { NamedError } from '@better-effect/core';
import { notImplemented } from '@better-effect/kernel';

/** Which rule of the database a ConstraintViolation broke. @see https://better-effect.dev/api/sql-pg/constraint-kind */
export type ConstraintKind =
  | 'foreign-key'
  | 'not-null'
  | 'check'
  | 'exclusion'
  | 'trigger'
  | 'other';

/** What every database failure carries: the driver error, its message and the deciding code. @see https://better-effect.dev/api/sql-pg/database-failure-fields */
export interface DatabaseFailureFields {
  readonly cause: unknown;
  readonly message?: string;
  readonly code?: string;
}

/** Fields of a failure that can name the broken constraint. @see https://better-effect.dev/api/sql-pg/constraint-fields */
export interface ConstraintFields extends DatabaseFailureFields {
  readonly constraint?: string;
}

/** Fields of a ConstraintViolation. @see https://better-effect.dev/api/sql-pg/constraint-violation-fields */
export interface ConstraintViolationFields extends ConstraintFields {
  readonly kind: ConstraintKind;
}

/** A database failure as it is serialised: no cause, no stack. @see https://better-effect.dev/api/sql-pg/database-failure-json */
export interface DatabaseFailureJSON<Tag extends string> {
  readonly [field: string]: unknown;
  readonly name: Tag;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
}

/** How toDatabaseFailure reads a lost connection. @see https://better-effect.dev/api/sql-pg/classify-options */
export interface ClassifyOptions {
  readonly commitSent?: boolean;
}

/** A unique or primary key already holds the value. @see https://better-effect.dev/api/sql-pg/unique-violation */
export class UniqueViolation extends NamedError('UniqueViolation')<ConstraintFields> {
  override toJSON(): DatabaseFailureJSON<'UniqueViolation'> {
    return notImplemented();
  }
}
/** Another constraint of the database was broken. @see https://better-effect.dev/api/sql-pg/constraint-violation */
export class ConstraintViolation extends NamedError(
  'ConstraintViolation',
)<ConstraintViolationFields> {
  override toJSON(): DatabaseFailureJSON<'ConstraintViolation'> {
    return notImplemented();
  }
}
/** The database ended this transaction to break a deadlock. @see https://better-effect.dev/api/sql-pg/deadlock */
export class Deadlock extends NamedError('Deadlock')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'Deadlock'> {
    return notImplemented();
  }
}
/** The transaction could not be serialised with the others. @see https://better-effect.dev/api/sql-pg/serialization-failure */
export class SerializationFailure extends NamedError(
  'SerializationFailure',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'SerializationFailure'> {
    return notImplemented();
  }
}
/** A statement or a lock wait ran out of time; safe to repeat. @see https://better-effect.dev/api/sql-pg/database-timeout */
export class DatabaseTimeout extends NamedError('DatabaseTimeout')<DatabaseFailureFields> {
  declare readonly transient: true;
  override toJSON(): DatabaseFailureJSON<'DatabaseTimeout'> {
    return notImplemented();
  }
}
/** The database could not be reached or the connection was lost; safe to repeat. @see https://better-effect.dev/api/sql-pg/connection-failed */
export class ConnectionFailed extends NamedError('ConnectionFailed')<DatabaseFailureFields> {
  declare readonly transient: true;
  override toJSON(): DatabaseFailureJSON<'ConnectionFailed'> {
    return notImplemented();
  }
}
/** The connection was lost after COMMIT was sent: check whether it landed before repeating. @see https://better-effect.dev/api/sql-pg/commit-outcome-unknown */
export class CommitOutcomeUnknown extends NamedError(
  'CommitOutcomeUnknown',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'CommitOutcomeUnknown'> {
    return notImplemented();
  }
}
/** Every other database failure. @see https://better-effect.dev/api/sql-pg/database-error */
export class DatabaseError extends NamedError('DatabaseError')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'DatabaseError'> {
    return notImplemented();
  }
}

/** The failures of the database airlocks. @see https://better-effect.dev/api/sql-pg/database-failure */
export type DatabaseFailure =
  | UniqueViolation
  | ConstraintViolation
  | Deadlock
  | SerializationFailure
  | DatabaseTimeout
  | ConnectionFailed
  | CommitOutcomeUnknown
  | DatabaseError;
