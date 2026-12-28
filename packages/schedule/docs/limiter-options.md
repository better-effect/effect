# LimiterOptions

The options of `limiter`: how many calls run in a window of milliseconds, and the store and key of a shared budget.

```dts
export type LimiterOptions = LimiterBase & ({
    readonly store?: undefined;
    readonly key?: undefined;
} | {
    readonly store: KeyValueStore<string>;
    readonly key: string;
});
```

## Examples

Two limiters with one store and one key share one budget. A store that never answers holds its call, so give your store its own time limit:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { limiter } from '@better-effect/schedule';

const store = new Map<string, string>();
const send = op('send')(async () => 'sent');
const first = limiter({ limit: 1, window: 60_000, store, key: 'mail' })(send);
const second = limiter({ limit: 1, window: 60_000, store, key: 'mail' })(send);

assert.equal((await run(first)).kind, 'ok');
assert.equal((await run(second)).kind, 'failure');
```
