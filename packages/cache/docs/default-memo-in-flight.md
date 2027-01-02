# DEFAULT_MEMO_IN_FLIGHT

The `inFlight` value of `memo` when none is given: callers of one key share one load.

```dts
export declare const DEFAULT_MEMO_IN_FLIGHT = "share";
```

## Examples

With `'share'`, two calls for one key that run at the same time use one load:

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_MEMO_IN_FLIGHT, memo } from '@better-effect/cache';
import { all, op, run } from '@better-effect/core';

let loads = 0;
const loadUser = (id: string) =>
  op('loadUser')(async (ctx) => {
    loads += 1;
    await ctx.sleep(1);
    return `user ${id}`;
  });
const getUser = memo(loadUser, { inFlight: DEFAULT_MEMO_IN_FLIGHT });

await run(all([getUser('1'), getUser('1')]));
assert.equal(DEFAULT_MEMO_IN_FLIGHT, 'share');
assert.equal(loads, 1);
```
