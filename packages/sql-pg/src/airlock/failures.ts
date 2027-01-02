import { NamedError } from '@better-effect/core';

/** Which rule of the database a ConstraintViolation broke. @see https://better-effect.dev/api/sql-pg/ConstraintKind */
export type ConstraintKind =
  | 'foreign-key'
  | 'not-null'
  | 'check'
  | 'exclusion'
  | 'trigger'
  | 'other';

/** What every database failure carries: the driver error, its message and the deciding code. @see https://better-effect.dev/api/sql-pg/DatabaseFailureFields */
export interface DatabaseFailureFields {
  readonly cause: unknown;
  readonly message?: string;
  readonly code?: string;
}

/** Fields of a failure that can name the broken constraint. @see https://better-effect.dev/api/sql-pg/ConstraintFields */
export interface ConstraintFields extends DatabaseFailureFields {
  readonly constraint?: string;
}

/** Fields of a ConstraintViolation. @see https://better-effect.dev/api/sql-pg/ConstraintViolationFields */
export interface ConstraintViolationFields extends ConstraintFields {
  readonly kind: ConstraintKind;
}

/** A database failure as it is serialised: no cause, no stack. @see https://better-effect.dev/api/sql-pg/DatabaseFailureJSON */
export interface DatabaseFailureJSON<Tag extends string> {
  readonly [field: string]: unknown;
  readonly name: Tag;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
}

/** The `commitSent` option (default: `false`) tells `toDatabaseFailure` whether COMMIT was sent before a lost connection. @see https://better-effect.dev/api/sql-pg/ClassifyOptions */
export interface ClassifyOptions {
  readonly commitSent?: boolean;
}

function wireOf<Tag extends string>(
  failure: ConstraintFields & { readonly name: Tag; readonly message: string },
): DatabaseFailureJSON<Tag> {
  const { name, message, code, constraint } = failure;
  return {
    name,
    message,
    ...(code === undefined ? {} : { code }),
    ...(constraint === undefined ? {} : { constraint }),
  };
}

/** A unique or primary key already holds the value. @see https://better-effect.dev/api/sql-pg/UniqueViolation */
export class UniqueViolation extends NamedError('UniqueViolation')<ConstraintFields> {
  override toJSON(): DatabaseFailureJSON<'UniqueViolation'> {
    return wireOf(this);
  }
}

/** Another constraint of the database was broken. @see https://better-effect.dev/api/sql-pg/ConstraintViolation */
export class ConstraintViolation extends NamedError(
  'ConstraintViolation',
)<ConstraintViolationFields> {
  override toJSON(): DatabaseFailureJSON<'ConstraintViolation'> {
    return wireOf(this);
  }
}

/** The database ended this transaction to break a deadlock. @see https://better-effect.dev/api/sql-pg/Deadlock */
export class Deadlock extends NamedError('Deadlock')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'Deadlock'> {
    return wireOf(this);
  }
}

/** The transaction could not be serialised with the others. @see https://better-effect.dev/api/sql-pg/SerializationFailure */
export class SerializationFailure extends NamedError(
  'SerializationFailure',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'SerializationFailure'> {
    return wireOf(this);
  }
}

/** A statement or a lock wait ran out of time; safe to repeat. @see https://better-effect.dev/api/sql-pg/DatabaseTimeout */
export class DatabaseTimeout extends NamedError('DatabaseTimeout')<DatabaseFailureFields> {
  readonly transient = true;
  override toJSON(): DatabaseFailureJSON<'DatabaseTimeout'> {
    return wireOf(this);
  }
}

/** The database could not be reached or the connection was lost; safe to repeat. @see https://better-effect.dev/api/sql-pg/ConnectionFailed */
export class ConnectionFailed extends NamedError('ConnectionFailed')<DatabaseFailureFields> {
  readonly transient = true;
  override toJSON(): DatabaseFailureJSON<'ConnectionFailed'> {
    return wireOf(this);
  }
}

/** The connection was lost after COMMIT was sent: check whether it landed before repeating. @see https://better-effect.dev/api/sql-pg/CommitOutcomeUnknown */
export class CommitOutcomeUnknown extends NamedError(
  'CommitOutcomeUnknown',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'CommitOutcomeUnknown'> {
    return wireOf(this);
  }
}

/** Every other database failure. @see https://better-effect.dev/api/sql-pg/DatabaseError */
export class DatabaseError extends NamedError('DatabaseError')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJSON<'DatabaseError'> {
    return wireOf(this);
  }
}

/** The failures of the database airlocks. @see https://better-effect.dev/api/sql-pg/DatabaseFailure */
export type DatabaseFailure =
  | UniqueViolation
  | ConstraintViolation
  | Deadlock
  | SerializationFailure
  | DatabaseTimeout
  | ConnectionFailed
  | CommitOutcomeUnknown
  | DatabaseError;
