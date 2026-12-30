# toDatabaseFailure

The failure for what a Postgres, MySQL, SQLite or SQL Server driver threw; it never throws itself.

```dts
export declare function toDatabaseFailure(thrown: unknown, options?: ClassifyOptions): DatabaseFailure;
```

## Examples

A Postgres driver error with the code `23505` becomes a `UniqueViolation`. The failure keeps the driver error as its `cause`.

```ts
import { strict as assert } from 'node:assert';
import { toDatabaseFailure, UniqueViolation } from '@better-effect/sql-pg';

const thrown = { code: '23505', message: 'duplicate key value' };
const failure = toDatabaseFailure(thrown);

assert.equal(failure instanceof UniqueViolation, true);
assert.equal(failure.code, '23505');
assert.equal(failure.cause, thrown);
```
