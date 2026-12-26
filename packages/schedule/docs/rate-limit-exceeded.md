# RateLimitExceeded

The failure of a call over the limit: `retryAfter` is the time in milliseconds until the next call can run.

```dts
export declare class RateLimitExceeded extends RateLimitExceeded_base<{
    readonly key?: string;
    readonly retryAfter: number;
    readonly limit: number;
    readonly remaining: number;
}> {
}
```

## Examples

`key` is there only when the limiter has a store. A limiter in memory has no key, so the field is absent:

```ts
import { strict as assert } from 'node:assert';
import { RateLimitExceeded } from '@better-effect/schedule';

const shared = new RateLimitExceeded({ key: 'mail', retryAfter: 1000, limit: 5, remaining: 0 });

assert.equal(shared.name, 'RateLimitExceeded');
assert.equal(shared.key, 'mail');
assert.equal(shared.retryAfter, 1000);

const inMemory = new RateLimitExceeded({ retryAfter: 500, limit: 5, remaining: 0 });

assert.equal(inMemory.retryAfter, 500);
assert.equal('key' in inMemory, false);
```
