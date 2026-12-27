# ConstraintViolationFields

Fields of a ConstraintViolation.

```dts
export interface ConstraintViolationFields extends ConstraintFields {
    readonly kind: ConstraintKind;
}
```

## Examples

Use the fields to build a `ConstraintViolation` by hand, for example in a test.

```ts
import { strict as assert } from 'node:assert';
import { ConstraintViolation } from '@better-effect/sql-pg';
import type { ConstraintViolationFields } from '@better-effect/sql-pg';

const fields: ConstraintViolationFields = {
  cause: new Error('check failed'),
  kind: 'check',
  constraint: 'orders_total_check',
};
const failure = new ConstraintViolation(fields);

assert.equal(failure.kind, 'check');
assert.equal(failure.constraint, 'orders_total_check');
```
