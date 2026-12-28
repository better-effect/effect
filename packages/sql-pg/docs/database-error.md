# DatabaseError

Every other database failure.

```dts
export declare class DatabaseError extends DatabaseError_base<DatabaseFailureFields> {
    toJSON(): DatabaseFailureJSON<'DatabaseError'>;
}
```

## Examples

A syntax error (`42601`) has no class of its own. It is a `DatabaseError` that keeps the code.

```ts
import { strict as assert } from 'node:assert';
import { DatabaseError, toDatabaseFailure } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({ code: '42601', message: 'syntax error' });

assert.ok(failure instanceof DatabaseError);
assert.equal(failure.code, '42601');
assert.equal(failure.message, 'syntax error');
```
