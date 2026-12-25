/** Classifies a driver error into a stable database failure. @see https://better-effect.dev/api/sql-pg/toDatabaseFailure */
export { toDatabaseFailure } from './airlock/classify.ts';
/** A unique or primary key already holds the value. @see https://better-effect.dev/api/sql-pg/UniqueViolation */
/** Another constraint of the database was broken. @see https://better-effect.dev/api/sql-pg/ConstraintViolation */
/** The database ended this transaction to break a deadlock. @see https://better-effect.dev/api/sql-pg/Deadlock */
/** The transaction could not be serialised with the others. @see https://better-effect.dev/api/sql-pg/SerializationFailure */
/** A statement or a lock wait ran out of time; safe to repeat. @see https://better-effect.dev/api/sql-pg/DatabaseTimeout */
/** The database could not be reached or the connection was lost; safe to repeat. @see https://better-effect.dev/api/sql-pg/ConnectionFailed */
/** The connection was lost after COMMIT was sent. @see https://better-effect.dev/api/sql-pg/CommitOutcomeUnknown */
/** Every other database failure. @see https://better-effect.dev/api/sql-pg/DatabaseError */
export {
  UniqueViolation,
  ConstraintViolation,
  Deadlock,
  SerializationFailure,
  DatabaseTimeout,
  ConnectionFailed,
  CommitOutcomeUnknown,
  DatabaseError,
} from './airlock/failures.ts';
/** Which rule of the database a ConstraintViolation broke. @see https://better-effect.dev/api/sql-pg/ConstraintKind */
/** What every database failure carries. @see https://better-effect.dev/api/sql-pg/DatabaseFailureFields */
/** Fields of a failure that can name the broken constraint. @see https://better-effect.dev/api/sql-pg/ConstraintFields */
/** Fields of a ConstraintViolation. @see https://better-effect.dev/api/sql-pg/ConstraintViolationFields */
/** A database failure as it is serialised. @see https://better-effect.dev/api/sql-pg/DatabaseFailureJSON */
/** How toDatabaseFailure reads a lost connection. @see https://better-effect.dev/api/sql-pg/ClassifyOptions */
/** The failures of the database airlocks. @see https://better-effect.dev/api/sql-pg/DatabaseFailure */
export type {
  ConstraintKind,
  DatabaseFailureFields,
  ConstraintFields,
  ConstraintViolationFields,
  DatabaseFailureJSON,
  ClassifyOptions,
  DatabaseFailure,
} from './airlock/failures.ts';
