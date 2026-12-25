# DatabaseFailure

The failures of the database airlocks.

```dts
export type DatabaseFailure = UniqueViolation | ConstraintViolation | Deadlock | SerializationFailure | DatabaseTimeout | ConnectionFailed | CommitOutcomeUnknown | DatabaseError;
```

## Examples

No examples yet.
