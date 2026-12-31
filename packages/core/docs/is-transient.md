# isTransient

Tells whether a failure carries the flag `transient: true`.

```dts
export declare const isTransient: (failure: unknown) => boolean;
```

## Examples

`isTransient` is the default value of `retryOnError` in `airlock`: a failure is retried when it carries `transient: true`. It reads the property `transient` of the failure, own or inherited, and only the boolean `true` counts. A value such as `'true'` or `1` gives `false`, and so does a failure that is not an object, such as a string, `null` or a function.

```ts
import { strict as assert } from 'node:assert';
import { isTransient } from '@better-effect/core';

assert.equal(isTransient({ name: 'Timeout', transient: true }), true);
assert.equal(isTransient({ name: 'Timeout', transient: false }), false);
assert.equal(isTransient({ name: 'Timeout' }), false);
assert.equal(isTransient({ name: 'Timeout', transient: 'true' }), false);
```
