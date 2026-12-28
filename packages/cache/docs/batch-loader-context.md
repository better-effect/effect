# BatchLoaderContext

What a batch loader gets next to its keys: the shared signal, and the clock and random source of the first caller.

```dts
export interface BatchLoaderContext {
    readonly signal: AbortSignal;
    readonly clock?: Clock;
    readonly random?: () => number;
}
```

## Examples

A loader passes `signal` to its own work. The signal aborts only when every caller has left:

```ts
import { strict as assert } from 'node:assert';
import { setTimeout as delay } from 'node:timers/promises';
import { ok, run } from '@better-effect/core';
import { batch } from '@better-effect/cache';
import type { BatchLoaderContext } from '@better-effect/cache';

const loadNames = async (ids: readonly number[], { signal }: BatchLoaderContext) => {
  await delay(1, undefined, { signal });
  return ids.map((id) => ok(`user ${String(id)}`));
};

const getName = batch(loadNames);

assert.deepEqual(await run(getName(1)), { kind: 'ok', value: 'user 1' });
```
