# DEFAULT_LIMITER_ALGORITHM

The `algorithm` of `limiter` when none is given: a bucket that refills all the time.

```dts
export declare const DEFAULT_LIMITER_ALGORITHM = "token-bucket";
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_LIMITER_ALGORITHM } from '@better-effect/schedule';

assert.equal(DEFAULT_LIMITER_ALGORITHM, 'token-bucket');
```
