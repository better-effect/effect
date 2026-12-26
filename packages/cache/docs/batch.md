# batch

Collects single-key calls into one loader call and keeps the abort signal and the typed failure of each caller.

```dts
export declare function batch<K, V, E = never>(loader: BatchLoader<K, V, E>, options?: BatchOptions<K>): (key: K) => Op<V, E>;
```

## Examples

Three calls that are made together become one call of the loader:

```ts
import { strict as assert } from 'node:assert';
import { all, ok, run } from '@better-effect/core';
import { batch } from '@better-effect/cache';

const calls: (readonly number[])[] = [];

const getName = batch(async (ids: readonly number[]) => {
  calls.push(ids);
  return ids.map((id) => ok(`user ${String(id)}`));
});

const result = await run(all([getName(1), getName(2), getName(3)]));

assert.deepEqual(result, { kind: 'ok', value: ['user 1', 'user 2', 'user 3'] });
assert.deepEqual(calls, [[1, 2, 3]]);
```
