# ConstraintFields

Fields of a failure that can name the broken constraint.

```dts
export interface ConstraintFields extends DatabaseFailureFields {
    readonly constraint?: string;
}
```

## Examples

One function can read the constraint name of each failure that carries these fields.

```ts
import { strict as assert } from 'node:assert';
import type { ConstraintFields } from '@better-effect/sql-pg';

const constraintName = (fields: ConstraintFields): string => fields.constraint ?? 'unnamed';

const named: ConstraintFields = { cause: new Error('duplicate'), constraint: 'users_email_key' };
const unnamed: ConstraintFields = { cause: new Error('duplicate') };

assert.equal(constraintName(named), 'users_email_key');
assert.equal(constraintName(unnamed), 'unnamed');
```
