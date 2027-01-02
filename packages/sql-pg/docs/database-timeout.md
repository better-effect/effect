# DatabaseTimeout

A statement or a lock wait ran out of time; safe to repeat.

```dts
export declare class DatabaseTimeout extends DatabaseTimeout_base<DatabaseFailureFields> {
    readonly transient = true;
    toJSON(): DatabaseFailureJSON<'DatabaseTimeout'>;
}
```

## Examples

A canceled statement (`57014`) is a `DatabaseTimeout`, which is marked `transient`.

```ts
import { strict as assert } from 'node:assert';
import { DatabaseTimeout, toDatabaseFailure } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({ code: '57014', message: 'canceling statement' });

assert.ok(failure instanceof DatabaseTimeout);
assert.equal(failure.code, '57014');
assert.equal(failure.transient, true);
```
