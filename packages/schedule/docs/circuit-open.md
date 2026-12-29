# CircuitOpen

The failure of a call that an open `breaker` rejects: `retryAfter` is the time to wait in milliseconds.

```dts
export declare class CircuitOpen extends CircuitOpen_base<{
    readonly retryAfter: number;
    readonly key?: string;
    readonly message?: string;
}> {
}
```

## Examples

Tell it apart from the failures of the op by its `name`, then read `retryAfter`.

```ts
import { strict as assert } from 'node:assert';
import { NamedError, op, run } from '@better-effect/core';
import { breaker } from '@better-effect/schedule';

class SearchDown extends NamedError('SearchDown') {}

const search = op<{ errors: SearchDown }>('search')(async (context) =>
  context.fail(new SearchDown()),
);

const guarded = breaker({ failureThreshold: 1, cooldown: 10_000 })(search);

await run(guarded);
const rejected = await run(guarded);

assert.ok(rejected.kind === 'failure' && rejected.error.name === 'CircuitOpen');
assert.ok(rejected.error.retryAfter > 0);
assert.ok(rejected.error.retryAfter <= 10_000);
```
