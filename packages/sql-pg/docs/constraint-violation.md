# ConstraintViolation

Another constraint of the database was broken.

```dts
export declare class ConstraintViolation extends ConstraintViolation_base<ConstraintViolationFields> {
    toJSON(): DatabaseFailureJSON<'ConstraintViolation'>;
}
```

## Examples

A missing required value (`23502`) is a `ConstraintViolation` of the kind `not-null`.

```ts
import { strict as assert } from 'node:assert';
import { ConstraintViolation, toDatabaseFailure } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({ code: '23502', message: 'null value in column "email"' });

assert.ok(failure instanceof ConstraintViolation);
assert.equal(failure.kind, 'not-null');
assert.equal(failure.code, '23502');
```
