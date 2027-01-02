export const SQL_FAILURE_TYPES_TEXT = `
/** Which rule of the database a ConstraintViolation broke. */
export type ConstraintKind =
  'foreign-key' | 'not-null' | 'check' | 'exclusion' | 'trigger' | 'other';

/** What every database failure carries: the driver error, its message and the deciding code. */
export interface DatabaseFailureFields {
  readonly cause: unknown;
  readonly message?: string;
  readonly code?: string;
}

/** Fields of a failure that can name the broken constraint. */
export interface ConstraintFields extends DatabaseFailureFields {
  readonly constraint?: string;
}

/** Fields of a ConstraintViolation. */
export interface ConstraintViolationFields extends ConstraintFields {
  readonly kind: ConstraintKind;
}

/** A database failure as it is serialised: no cause, no stack. */
export type DatabaseFailureJson<Tag extends string> = {
  readonly name: Tag;
  readonly message: string;
  readonly code?: string;
  readonly constraint?: string;
};

/** How toDatabaseFailure reads a lost connection. */
export interface ClassifyOptions {
  readonly commitSent?: boolean;
}

function wireOf<Tag extends string>(failure: DatabaseFailureJson<Tag>): DatabaseFailureJson<Tag> {
  const { name, message, code, constraint } = failure;
  return {
    name,
    message,
    ...(code === undefined ? {} : { code }),
    ...(constraint === undefined ? {} : { constraint }),
  };
}

/** A unique or primary key already holds the value. */
export class UniqueViolation extends NamedError('UniqueViolation')<ConstraintFields> {
  override toJSON(): DatabaseFailureJson<'UniqueViolation'> {
    return wireOf(this);
  }
}

/** Another constraint of the database was broken. */
export class ConstraintViolation extends NamedError(
  'ConstraintViolation',
)<ConstraintViolationFields> {
  override toJSON(): DatabaseFailureJson<'ConstraintViolation'> {
    return wireOf(this);
  }
}

/** The database ended this transaction to break a deadlock. */
export class Deadlock extends NamedError('Deadlock')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'Deadlock'> {
    return wireOf(this);
  }
}

/** The transaction could not be serialised with the others. */
export class SerializationFailure extends NamedError(
  'SerializationFailure',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'SerializationFailure'> {
    return wireOf(this);
  }
}

/** A statement or a lock wait ran out of time; safe to repeat. */
export class DatabaseTimeout extends NamedError('DatabaseTimeout')<DatabaseFailureFields> {
  readonly transient = true;
  override toJSON(): DatabaseFailureJson<'DatabaseTimeout'> {
    return wireOf(this);
  }
}

/** The database could not be reached or the connection was lost; safe to repeat. */
export class ConnectionFailed extends NamedError('ConnectionFailed')<DatabaseFailureFields> {
  readonly transient = true;
  override toJSON(): DatabaseFailureJson<'ConnectionFailed'> {
    return wireOf(this);
  }
}

/** The connection was lost after COMMIT was sent: check whether it landed before repeating. */
export class CommitOutcomeUnknown extends NamedError(
  'CommitOutcomeUnknown',
)<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'CommitOutcomeUnknown'> {
    return wireOf(this);
  }
}

/** Every other database failure. */
export class DatabaseError extends NamedError('DatabaseError')<DatabaseFailureFields> {
  override toJSON(): DatabaseFailureJson<'DatabaseError'> {
    return wireOf(this);
  }
}

/** The failures of the database airlocks. */
export type DatabaseFailure =
  | UniqueViolation
  | ConstraintViolation
  | Deadlock
  | SerializationFailure
  | DatabaseTimeout
  | ConnectionFailed
  | CommitOutcomeUnknown
  | DatabaseError;
`;
