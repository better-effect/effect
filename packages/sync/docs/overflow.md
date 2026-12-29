# Overflow

How a full channel treats the next item: wait, drop or slide.

```dts
export type Overflow = 'wait' | 'drop' | 'slide';
```

## Examples

A full `drop` queue refuses the new item. A full `slide` queue removes the oldest item and takes the new one.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const dropping = channel<number>(1, { overflow: 'drop' });
const sliding = channel<number>(1, { overflow: 'slide' });

assert.deepEqual([dropping.trySend(1), dropping.trySend(2)], [true, false]);
assert.deepEqual([sliding.trySend(1), sliding.trySend(2)], [true, true]);
assert.equal(dropping.tryReceive(), 1);
assert.equal(sliding.tryReceive(), 2);
```
