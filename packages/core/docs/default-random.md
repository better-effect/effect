# DEFAULT_RANDOM

The source of random numbers that an op uses when its run context gives none.

```dts
export declare const DEFAULT_RANDOM: () => number;
```

## Examples

`DEFAULT_RANDOM` is the source of random numbers that an op uses for `ctx.random()` when the run context has no `random`. It calls `Math.random()` and gives a number from 0 up to, but not including, 1. A test passes a fixed source in the `random` field of the run context, so a random choice can be repeated.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_RANDOM, op, run } from '@better-effect/core';

const roll = op('roll')(async (ctx) => ctx.random());

const value = DEFAULT_RANDOM();
assert.ok(value >= 0 && value < 1);

const seen = await run(roll);
assert.ok(seen.kind === 'ok' && seen.value >= 0 && seen.value < 1);

assert.deepEqual(await run(roll, {}, { random: () => 0.25 }), { kind: 'ok', value: 0.25 });
```
