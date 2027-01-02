# MainSignal

The name of a process signal that `runMain` can listen to.

```dts
export type MainSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGQUIT' | 'SIGBREAK';
```

## Examples

`MainSignal` is the union of the signal names that `runMain` can listen to: `'SIGINT'`, `'SIGTERM'`, `'SIGHUP'`, `'SIGQUIT'` and `'SIGBREAK'`.

When a configured signal arrives, `runMain` requests cancellation. If the result after shutdown is `aborted` and reporting succeeds, `runMain` sets the exit code to 128 plus the number of the first signal it received. A shutdown defect or timeout sets the exit code to 1.

```ts
import { op, runMain } from '@better-effect/core';
import type { MainSignal } from '@better-effect/core';

const signals: readonly MainSignal[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const app = op('app')(async () => 'done');

runMain(app, { signals });
```
