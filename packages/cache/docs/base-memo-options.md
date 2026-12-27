# BaseMemoOptions

The options of `memo` that do not depend on the arguments of the factory.

```dts
export interface BaseMemoOptions<A, E, K extends MemoKey = MemoKey> {
    readonly ttl?: number | ((result: Result<A, E>, key: K) => number);
    readonly capacity?: number;
    readonly inFlight?: 'share' | 'separate';
    readonly clock?: Clock;
    readonly persist?: MemoPersistOptions<A, E>;
}
```

## Examples

A test passes a fake clock as `clock` and moves it past the `ttl`, so no real time passes. Expiry does not read the clock of a run:

```ts
import { strict as assert } from 'node:assert';
import { memo } from '@better-effect/cache';
import { op, run } from '@better-effect/core';
import { fakeClock } from '@better-effect/test';

let loads = 0;
const loadPrice = (product: string) =>
  op('loadPrice')(async () => {
    loads += 1;
    return `${product}: 5 EUR`;
  });

const clock = fakeClock();
const price = memo(loadPrice, { ttl: 300_000, clock });

await run(price('tea'));
await clock.advance(299_999);
await run(price('tea'));
assert.equal(loads, 1);

await clock.advance(1);
await run(price('tea'));
assert.equal(loads, 2);
```
