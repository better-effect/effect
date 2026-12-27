# SerializationFailure

The transaction could not be serialised with the others.

```dts
export declare class SerializationFailure extends SerializationFailure_base<DatabaseFailureFields> {
    toJSON(): DatabaseFailureJSON<'SerializationFailure'>;
}
```

## Examples

The code `40001` becomes a `SerializationFailure`.

```ts
import { strict as assert } from 'node:assert';
import { SerializationFailure, toDatabaseFailure } from '@better-effect/sql-pg';

const failure = toDatabaseFailure({ code: '40001', message: 'could not serialize access' });

assert.ok(failure instanceof SerializationFailure);
assert.equal(failure.code, '40001');
```
