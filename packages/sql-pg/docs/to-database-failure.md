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

An airlock for Postgres uses it as the classifier. Copy this sample and call your driver in place of the body of `insertUser`. When the driver accepts an abort signal, forward the one that the airlock gives to the callback, so that a cancelled run also stops the query. With `retryOnError: false` the write runs at most once. Leave the option out for a call that is safe to repeat: the airlock then retries `DatabaseTimeout` and `ConnectionFailed`.

```ts
import { strict as assert } from 'node:assert';
import { airlock, run } from '@better-effect/core';
import type { Airlock } from '@better-effect/core';
import { toDatabaseFailure } from '@better-effect/sql-pg';
import type { DatabaseFailure } from '@better-effect/sql-pg';

const pg: Airlock<DatabaseFailure> = airlock({ classify: toDatabaseFailure, retryOnError: false });

async function insertUser(): Promise<string> {
  throw Object.assign(new Error('duplicate key value'), {
    code: '23505',
    constraint: 'users_email_key',
  });
}

const result = await run(pg(() => insertUser()));

const constraint =
  result.kind === 'failure' && result.error.name === 'UniqueViolation'
    ? result.error.constraint
    : undefined;
assert.equal(constraint, 'users_email_key');
```
