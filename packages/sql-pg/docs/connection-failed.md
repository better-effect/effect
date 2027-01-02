# ConnectionFailed

The database could not be reached or the connection was lost; safe to repeat.

```dts
export declare class ConnectionFailed extends ConnectionFailed_base<DatabaseFailureFields> {
    readonly transient = true;
    toJSON(): DatabaseFailureJSON<'ConnectionFailed'>;
}
```

## Examples

A refused socket becomes a `ConnectionFailed`, which is marked `transient`.

```ts
import { strict as assert } from 'node:assert';
import { ConnectionFailed, toDatabaseFailure } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' });

assert.ok(failure instanceof ConnectionFailed);
assert.equal(failure.code, 'ECONNREFUSED');
assert.equal(failure.transient, true);
```
