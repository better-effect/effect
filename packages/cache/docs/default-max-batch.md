# DEFAULT_MAX_BATCH

The most keys that one loader call of `batch` gets when `maxBatch` is not given.

```dts
export declare const DEFAULT_MAX_BATCH: number;
```

## Examples

The default sets no limit:

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_MAX_BATCH } from '@better-effect/cache';

assert.equal(DEFAULT_MAX_BATCH, Number.POSITIVE_INFINITY);
```
