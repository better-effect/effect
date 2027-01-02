# Permit

Permits held as one unit, given back together when the `using` block ends.

```dts
export interface Permit extends Disposable {
    readonly permits: number;
}
```

## Examples

Hold a permit with `using`. It returns when the block ends, also when the block throws.

```ts
import { strict as assert } from 'node:assert';
import { semaphore } from '@better-effect/sync';

const slots = semaphore(1);

async function fail(): Promise<void> {
  using permit = await slots.acquire();
  assert.equal(permit.permits, 1);
  assert.equal(slots.available, 0);
  throw new Error('the request failed');
}

await assert.rejects(fail(), { message: 'the request failed' });
assert.equal(slots.available, 1);
```
