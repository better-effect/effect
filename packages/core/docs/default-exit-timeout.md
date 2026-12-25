# DEFAULT_EXIT_TIMEOUT

The most milliseconds that the shutdown of `runMain` may take when the options have no `exitTimeout`.

```dts
export declare const DEFAULT_EXIT_TIMEOUT = 10000;
```

## Examples

`DEFAULT_EXIT_TIMEOUT` is the most time in milliseconds that the shutdown of `runMain` may take when the options have no `exitTimeout`: `10000`. When the time is up, the result is a defect with a `TimeoutLimitError`, and the process exits at once.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_EXIT_TIMEOUT, op, runMain } from '@better-effect/core';

assert.equal(DEFAULT_EXIT_TIMEOUT, 10_000);

const app = op('app')(async () => 'done');

runMain(app, { exitTimeout: DEFAULT_EXIT_TIMEOUT * 3 });
```
