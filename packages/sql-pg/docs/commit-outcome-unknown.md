# CommitOutcomeUnknown

The connection was lost after COMMIT was sent: check whether it landed before repeating.

```dts
export declare class CommitOutcomeUnknown extends CommitOutcomeUnknown_base<DatabaseFailureFields> {
    toJSON(): DatabaseFailureJSON<'CommitOutcomeUnknown'>;
}
```

## Examples

The connection drops after COMMIT was sent. The write may have landed, so check it before you repeat the transaction.

```ts
import { strict as assert } from 'node:assert';
import { CommitOutcomeUnknown, toDatabaseFailure } from '@better-effect/sql-pg';

const thrown = { code: '08006', message: 'connection failure' };
const failure = toDatabaseFailure(thrown, { commitSent: true });

assert.ok(failure instanceof CommitOutcomeUnknown);
assert.equal(failure.code, '08006');
assert.equal(failure.cause, thrown);
```
