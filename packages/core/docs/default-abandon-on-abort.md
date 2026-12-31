# DEFAULT_ABANDON_ON_ABORT

Whether an airlock abandons a pending call when its run signal aborts by default.

```dts
export declare const DEFAULT_ABANDON_ON_ABORT = false;
```

## Examples

`DEFAULT_ABANDON_ON_ABORT` is the `abandonOnAbort` value of an `airlock` without that option: `false`. The run then waits for a pending call to settle, also after an abort.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_ABANDON_ON_ABORT } from '@better-effect/core';

assert.strictEqual(DEFAULT_ABANDON_ON_ABORT, false);
```
