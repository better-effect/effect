# DEFAULT_MEMO_CAPACITY

The number of keys that one `memo` keeps when `capacity` is not given.

```dts
export declare const DEFAULT_MEMO_CAPACITY = 1000;
```

## Examples

When a new key goes over the capacity, `memo` drops the key that was used least recently:

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_MEMO_CAPACITY, memo } from '@better-effect/cache';
import { op, run } from '@better-effect/core';

const loadSquare = (side: number) => op('loadSquare')(async () => side * side);
const getSquare = memo(loadSquare);

for (let side = 0; side <= DEFAULT_MEMO_CAPACITY; side += 1) await run(getSquare(side));
assert.equal(DEFAULT_MEMO_CAPACITY, 1000);
assert.equal(getSquare.size, DEFAULT_MEMO_CAPACITY);
assert.equal(getSquare.has(0), false);
```
