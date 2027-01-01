# ClassifyOptions

The `commitSent` option (default: `false`) tells `toDatabaseFailure` whether COMMIT was sent before a lost connection.

```dts
export interface ClassifyOptions {
    readonly commitSent?: boolean;
}
```

## Examples

A lost connection (`08006`) is safe to repeat unless COMMIT was already sent. With `commitSent: true` the failure is `CommitOutcomeUnknown`, without it `ConnectionFailed`.

```ts
import { strict as assert } from 'node:assert';
import { CommitOutcomeUnknown, ConnectionFailed, toDatabaseFailure } from '@better-effect/sql-pg';
import type { ClassifyOptions } from '@better-effect/sql-pg';

const thrown = { code: '08006', message: 'connection failure' };
const options: ClassifyOptions = { commitSent: true };

assert.equal(toDatabaseFailure(thrown, options) instanceof CommitOutcomeUnknown, true);
assert.equal(toDatabaseFailure(thrown) instanceof ConnectionFailed, true);
```
