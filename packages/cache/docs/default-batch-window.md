# DEFAULT_BATCH_WINDOW

The `window` of `batch` in ms when none is given: one macrotask turn.

```dts
export declare const DEFAULT_BATCH_WINDOW = 0;
```

## Examples

The default waits for one macrotask turn, not for a timer:

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_BATCH_WINDOW } from '@better-effect/cache';

assert.equal(DEFAULT_BATCH_WINDOW, 0);
```
