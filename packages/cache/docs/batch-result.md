# BatchResult

What a batch loader returns: one result for each key in key order, or one result that wraps that array.

```dts
export type BatchResult<V, E> = readonly Result<V, E>[] | Result<readonly Result<V, E>[], E>;
```

## Examples

One result for each key, and the same array wrapped in one result:

```ts
import { strict as assert } from 'node:assert';
import { err, ok } from '@better-effect/core';
import type { BatchResult } from '@better-effect/cache';

const rows = [ok('Ada'), err('no user 2')];

const byKey: BatchResult<string, string> = rows;
const wrapped: BatchResult<string, string> = ok(rows);

assert.deepEqual(byKey, [
  { kind: 'ok', value: 'Ada' },
  { kind: 'failure', error: 'no user 2' },
]);
assert.deepEqual(wrapped, { kind: 'ok', value: rows });
```
