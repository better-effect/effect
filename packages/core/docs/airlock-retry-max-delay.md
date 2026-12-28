# AIRLOCK_RETRY_MAX_DELAY

The value, in milliseconds, that the upper limit of the default wait of `airlock` never passes.

```dts
export declare const AIRLOCK_RETRY_MAX_DELAY = 2000;
```

## Examples

`AIRLOCK_RETRY_MAX_DELAY` is the value that the upper limit of the default wait of `airlock` never passes: `2000` milliseconds. In this sample `random` gives 1, so each wait is the whole limit.

```ts
import { strict as assert } from 'node:assert';
import { AIRLOCK_RETRY_MAX_DELAY, airlock, run } from '@better-effect/core';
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

const load = airlock({ classify: () => ({ transient: true }), times: 7 })(async () => {
  throw new Error('the server is down');
});
const result = await run(load, {}, { clock, random: () => 1 });

assert.equal(AIRLOCK_RETRY_MAX_DELAY, 2000);
assert.equal(result.kind, 'failure');
assert.deepEqual(waits.slice(-3), [1600, AIRLOCK_RETRY_MAX_DELAY, AIRLOCK_RETRY_MAX_DELAY]);
```
