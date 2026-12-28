# LimiterAlgorithm

How `limiter` counts calls: a token bucket, or the fixed window that code migrated from Effect uses.

```dts
export type LimiterAlgorithm = 'token-bucket' | 'fixed-window';
```

## Examples

`'fixed-window'` is for code migrated from Effect. Any other value than the two names is a `TypeError` at the call to `limiter`.

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { limiter } from '@better-effect/schedule';

const send = op('send')(async () => 'sent');
const limited = limiter({ limit: 1, window: 60_000, algorithm: 'fixed-window' })(send);

assert.equal((await run(limited)).kind, 'ok');
assert.equal((await run(limited)).kind, 'failure');
```
