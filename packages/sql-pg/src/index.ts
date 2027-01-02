export { toDatabaseFailure } from './airlock/classify.ts';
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
export type {
  ConstraintKind,
  DatabaseFailureFields,
  ConstraintFields,
  ConstraintViolationFields,
  DatabaseFailureJSON,
  ClassifyOptions,
  DatabaseFailure,
} from './airlock/failures.ts';
