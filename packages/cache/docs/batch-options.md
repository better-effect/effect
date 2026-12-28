# BatchOptions

The options of `batch`: how keys are compared, how many go into one call, and how long a window stays open.

```dts
export interface BatchOptions<K> {
    readonly key?: (key: K) => MemoKey;
    readonly maxBatch?: number;
    readonly window?: number;
}
```

## Examples

With `maxBatch: 2`, three keys become two calls of the loader:

```ts
import { strict as assert } from 'node:assert';
import { all, ok, run } from '@better-effect/core';
import { batch } from '@better-effect/cache';
import type { BatchOptions } from '@better-effect/cache';

const calls: (readonly number[])[] = [];
const options: BatchOptions<number> = { maxBatch: 2 };

const double = batch(async (keys: readonly number[]) => {
  calls.push(keys);
  return keys.map((key) => ok(key * 2));
}, options);

const result = await run(all([double(1), double(2), double(3)]));

assert.deepEqual(result, { kind: 'ok', value: [2, 4, 6] });
assert.deepEqual(calls, [[1, 2], [3]]);
```
