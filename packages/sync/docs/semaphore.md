# semaphore

## `semaphore`

Makes a semaphore with the given number of permits.

```dts
export declare function semaphore(capacity: number): Semaphore;
```

## `Semaphore`

Shares a number of permits and serves waiting callers in arrival order.

```dts
export interface Semaphore {
    readonly acquire: (options?: AcquireOptions) => Promise<Permit>;
    readonly available: number;
    readonly resize: (capacity: number) => void;
}
```

## Examples

A partner API allows two requests at once. Three requests start, and the third waits until a permit returns.

```ts
import { strict as assert } from 'node:assert';
import { semaphore } from '@better-effect/sync';

const partner = semaphore(2);
let running = 0;
let most = 0;

async function request(): Promise<void> {
  using permit = await partner.acquire();
  running += permit.permits;
  most = Math.max(most, running);
  await Promise.resolve();
  running -= permit.permits;
}

await Promise.all([request(), request(), request()]);

assert.equal(most, 2);
assert.equal(partner.available, 2);
```

Call `resize` to change the capacity. `available` is the number of free permits.

```ts
import { strict as assert } from 'node:assert';
import { semaphore } from '@better-effect/sync';

const slots = semaphore(1);
assert.equal(slots.available, 1);

slots.resize(2);

using both = await slots.acquire({ permits: 2 });
assert.equal(both.permits, 2);
assert.equal(slots.available, 0);
```
