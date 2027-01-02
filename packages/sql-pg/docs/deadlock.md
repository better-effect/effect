# Deadlock

The database ended this transaction to break a deadlock.

```dts
export declare class Deadlock extends Deadlock_base<DatabaseFailureFields> {
    toJSON(): DatabaseFailureJSON<'Deadlock'>;
}
```

## Examples

The Postgres code `40P01` becomes a `Deadlock`.

```ts
import { strict as assert } from 'node:assert';
import { Deadlock, toDatabaseFailure } from '@better-effect/sql-pg';

const thrown = { code: '40P01', message: 'deadlock detected' };
const failure = toDatabaseFailure(thrown);

assert.ok(failure instanceof Deadlock);
assert.equal(failure.code, '40P01');
assert.equal(failure.cause, thrown);
```
