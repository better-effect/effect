# UniqueViolation

A unique or primary key already holds the value.

```dts
export declare class UniqueViolation extends UniqueViolation_base<ConstraintFields> {
    toJSON(): DatabaseFailureJSON<'UniqueViolation'>;
}
```

## Examples

A duplicate key keeps the name of the constraint, so you can tell which value is taken.

```ts
import { strict as assert } from 'node:assert';
import { toDatabaseFailure, UniqueViolation } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({
  code: '23505',
  constraint: 'users_email_key',
  message: 'duplicate key value',
});

assert.ok(failure instanceof UniqueViolation);
assert.equal(failure.constraint, 'users_email_key');
```
