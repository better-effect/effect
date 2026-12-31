# AIRLOCK_RETRY_FACTOR

The number that multiplies the upper limit of the default wait of `airlock` after each retry.

```dts
export declare const AIRLOCK_RETRY_FACTOR = 2;
```

## Examples

`AIRLOCK_RETRY_FACTOR` multiplies the upper limit of the default wait of `airlock` after each retry: `2`. In this sample `random` gives 1, so each wait is the whole limit.

```ts
import { strict as assert } from 'node:assert';
import { AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_FACTOR, airlock, run } from '@better-effect/core';
import type { Clock } from '@better-effect/core';

let time = 0;
const waits: number[] = [];
const clock: Clock = {
  now: () => time,
  monotonic: () => time,
  sleep: async (ms) => {
    time += ms;
    waits.push(ms);
  },
};

const load = airlock({ classify: () => ({ transient: true }), times: 2 })(async () => {
  throw new Error('the server is down');
});
const result = await run(load, {}, { clock, random: () => 1 });

assert.equal(AIRLOCK_RETRY_FACTOR, 2);
assert.equal(result.kind, 'failure');
assert.deepEqual(waits, [AIRLOCK_RETRY_BASE, AIRLOCK_RETRY_BASE * AIRLOCK_RETRY_FACTOR]);
```
