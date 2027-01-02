# AcquireOptions

The options of `Semaphore.acquire`.

```dts
export interface AcquireOptions {
    readonly permits?: number;
    readonly signal?: AbortSignal;
}
```

## Examples

Pass a `signal` to stop a wait. When the signal aborts, the wait rejects with `signal.reason` and takes no permit.

```ts
import { strict as assert } from 'node:assert';
import { semaphore } from '@better-effect/sync';

const slots = semaphore(1);
const request = new AbortController();

{
  using held = await slots.acquire();
  const waiting = slots.acquire({ permits: held.permits, signal: request.signal });
  request.abort('cancelled by the user');

  await assert.rejects(waiting, (reason) => reason === 'cancelled by the user');
  assert.equal(slots.available, 0);
}

assert.equal(slots.available, 1);
```
