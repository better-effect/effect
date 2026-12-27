# DatabaseFailureJSON

A database failure as it is serialised: no cause, no stack.

```dts
export interface DatabaseFailureJSON<Tag extends string> {
    readonly [field: string]: unknown;
    readonly name: Tag;
    readonly message: string;
    readonly code?: string;
    readonly constraint?: string;
}
```

## Examples

The serialised form of a failure holds no `cause` and no `stack`.

```ts
import { strict as assert } from 'node:assert';
import { toDatabaseFailure, UniqueViolation } from '@better-effect/sql-pg';
import type { DatabaseFailureJSON } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({
  code: '23505',
  constraint: 'users_email_key',
  message: 'duplicate key value',
});
assert.ok(failure instanceof UniqueViolation);
const json: DatabaseFailureJSON<'UniqueViolation'> = failure.toJSON();

assert.deepEqual(json, {
  name: 'UniqueViolation',
  message: 'duplicate key value',
  code: '23505',
  constraint: 'users_email_key',
});
```
