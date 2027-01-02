# DatabaseFailure

The failures of the database airlocks.

```dts
export type DatabaseFailure = UniqueViolation | ConstraintViolation | Deadlock | SerializationFailure | DatabaseTimeout | ConnectionFailed | CommitOutcomeUnknown | DatabaseError;
```

## Examples

Take the union as the parameter type to decide what to do with any database failure.

```ts
import { strict as assert } from 'node:assert';
import { toDatabaseFailure } from '@better-effect/sql-pg';
import type { DatabaseFailure } from '@better-effect/sql-pg';

const nextStep = (failure: DatabaseFailure): 'repeat' | 'check' | 'report' => {
  if (failure.name === 'CommitOutcomeUnknown') return 'check';
  return 'transient' in failure ? 'repeat' : 'report';
};

const lost = { code: '08006', message: 'connection failure' };

assert.equal(nextStep(toDatabaseFailure(lost)), 'repeat');
assert.equal(nextStep(toDatabaseFailure(lost, { commitSent: true })), 'check');
assert.equal(nextStep(toDatabaseFailure({ code: '42601' })), 'report');
```
