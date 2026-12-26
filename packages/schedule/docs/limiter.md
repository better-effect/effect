# limiter

Limits how often an op runs: a call over the limit fails with `RateLimitExceeded`, or waits when `wait` is true.

```dts
export declare function limiter(options: LimiterOptions): <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | RateLimitExceeded, Deps<O>>;
```

## Examples

A limit of one call per minute. The second call fails at once and says how long to wait:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { limiter } from '@better-effect/schedule';

const send = op('send')(async () => 'sent');
const limited = limiter({ limit: 1, window: 60_000 })(send);

const first = await run(limited);
assert.equal(first.kind, 'ok');

const second = await run(limited);
assert.ok(second.kind === 'failure');
assert.equal(second.error.name, 'RateLimitExceeded');
assert.ok(second.error.retryAfter > 0);
```
