# DEFAULT_PERMITS

The number of permits that `acquire` takes when the caller gives none.

```dts
export declare const DEFAULT_PERMITS = 1;
```

## Examples

A call of `acquire` with no options takes this number of permits.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_PERMITS, semaphore } from '@better-effect/sync';

const slots = semaphore(2);
using permit = await slots.acquire();

assert.equal(permit.permits, DEFAULT_PERMITS);
```
