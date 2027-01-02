# TryReceiveAllOptions

The upper bound on how many ready items one non-waiting read takes.

```dts
export interface TryReceiveAllOptions {
    readonly max?: number;
}
```

## Examples

`max` bounds one batch. The other items stay in the queue.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const jobs = channel<number>(3);
for (const job of [1, 2, 3]) jobs.trySend(job);

assert.deepEqual(jobs.tryReceiveAll({ max: 2 }), [1, 2]);
assert.equal(jobs.size, 1);
```
