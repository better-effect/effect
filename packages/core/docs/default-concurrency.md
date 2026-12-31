# DEFAULT_CONCURRENCY

The default `concurrency` of `all` and `allSettled`: every op starts at once.

```dts
export declare const DEFAULT_CONCURRENCY = "unbounded";
```

## Examples

`DEFAULT_CONCURRENCY` is the limit that `all` and `allSettled` use when the options have no `concurrency`: `'unbounded'`, so every op starts at once. The `concurrency` option takes a positive whole number to run at most that many ops at a time.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_CONCURRENCY, all, op, run } from '@better-effect/core';
import type { AllOptions } from '@better-effect/core';

async function mostAtOnce(options?: AllOptions): Promise<number> {
  let running = 0;
  let most = 0;
  const step = op('step')(async (ctx) => {
    running += 1;
    most = Math.max(most, running);
    await ctx.sleep(1);
    running -= 1;
  });
  await run(all([step, step, step], options));
  return most;
}

assert.equal(DEFAULT_CONCURRENCY, 'unbounded');
assert.equal(await mostAtOnce(), 3);
assert.equal(await mostAtOnce({ concurrency: 1 }), 1);
```
