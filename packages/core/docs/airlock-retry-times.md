# AIRLOCK_RETRY_TIMES

The largest number of retries that `airlock` makes when the caller gives no `times`.

```dts
export declare const AIRLOCK_RETRY_TIMES = 3;
```

## Examples

`AIRLOCK_RETRY_TIMES` is the largest number of retries of an `airlock` without the option `times`: `3`. The first try is not a retry, so a call that always fails with a transient failure is tried `AIRLOCK_RETRY_TIMES + 1` times. The clock of this sample moves by the asked time at each sleep, so the sample does not wait.

```ts
import { strict as assert } from 'node:assert';
import {
  AIRLOCK_RETRY_BASE,
  AIRLOCK_RETRY_FACTOR,
  AIRLOCK_RETRY_MAX_DELAY,
  AIRLOCK_RETRY_TIMES,
  airlock,
  run,
} from '@better-effect/core';
import type { Clock } from '@better-effect/core';

const defaults = [
  AIRLOCK_RETRY_TIMES,
  AIRLOCK_RETRY_BASE,
  AIRLOCK_RETRY_FACTOR,
  AIRLOCK_RETRY_MAX_DELAY,
];
console.log(...defaults);
assert.deepEqual(defaults, [3, 100, 2, 2000]);

let time = 0;
const clock: Clock = {
  now: () => time,
  monotonic: () => time,
  sleep: async (ms) => {
    time += ms;
  },
};

const unavailable = { name: 'Unavailable', transient: true };
let tries = 0;
const load = airlock({ classify: () => unavailable })(async () => {
  tries += 1;
  throw new Error('the server is down');
});

assert.deepEqual(await run(load, {}, { clock }), { kind: 'failure', error: unavailable });
assert.equal(tries, AIRLOCK_RETRY_TIMES + 1);
```
