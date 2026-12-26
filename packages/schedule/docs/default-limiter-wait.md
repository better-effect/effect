# DEFAULT_LIMITER_WAIT

The `wait` of `limiter` when none is given: a call over the limit fails at once.

```dts
export declare const DEFAULT_LIMITER_WAIT = false;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_LIMITER_WAIT } from '@better-effect/schedule';

assert.equal(DEFAULT_LIMITER_WAIT, false);
```
