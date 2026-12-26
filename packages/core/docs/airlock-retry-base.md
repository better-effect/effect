# AIRLOCK_RETRY_BASE

The upper limit, in milliseconds, of the first default wait of `airlock` before a retry.

```dts
export declare const AIRLOCK_RETRY_BASE = 100;
```

## Examples

`AIRLOCK_RETRY_BASE` is the upper limit of the first default wait of `airlock`: `100` milliseconds. The wait is a random part of this limit. In this sample `random` gives 1, so the wait is the whole limit.

```ts
import { strict as assert } from 'node:assert';
import { AIRLOCK_RETRY_BASE, airlock, run } from '@better-effect/core';
import type { Clock } from '@better-effect/core';

let time = 0;
const clock: Clock = {
  now: () => time,
  monotonic: () => time,
  sleep: async (ms) => {
    time += ms;
  },
};

const load = airlock({ classify: () => ({ transient: true }), times: 1 })(async () => {
  throw new Error('the server is down');
});
const result = await run(load, {}, { clock, random: () => 1 });

assert.equal(AIRLOCK_RETRY_BASE, 100);
assert.equal(result.kind, 'failure');
assert.equal(time, AIRLOCK_RETRY_BASE);
```
