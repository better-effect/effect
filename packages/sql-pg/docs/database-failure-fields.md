# DatabaseFailureFields

What every database failure carries: the driver error, its message and the deciding code.

```dts
export interface DatabaseFailureFields {
    readonly cause: unknown;
    readonly message?: string;
    readonly code?: string;
}
```

## Examples

Only `cause` is required. The failure keeps what you give it.

```ts
import { strict as assert } from 'node:assert';
import { DatabaseError } from '@better-effect/sql-pg';
import type { DatabaseFailureFields } from '@better-effect/sql-pg';

const cause = new Error('disk full');
const fields: DatabaseFailureFields = { cause, message: cause.message, code: '53100' };
const failure = new DatabaseError(fields);

assert.equal(failure.cause, cause);
assert.equal(failure.message, 'disk full');
assert.equal(failure.code, '53100');
```
