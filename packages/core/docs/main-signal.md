# MainSignal

The name of a process signal that `runMain` can listen to.

```dts
export type MainSignal = 'SIGINT' | 'SIGTERM' | 'SIGHUP' | 'SIGQUIT' | 'SIGBREAK';
```

## Examples

`MainSignal` is the union of the signal names that `runMain` can listen to: `'SIGINT'`, `'SIGTERM'`, `'SIGHUP'`, `'SIGQUIT'` and `'SIGBREAK'`. A signal from the `signals` option aborts the op, and the process exits with 128 plus the number of the signal.

```ts
import { op, runMain } from '@better-effect/core';
import type { MainSignal } from '@better-effect/core';

const signals: readonly MainSignal[] = ['SIGINT', 'SIGTERM', 'SIGHUP'];

const app = op('app')(async () => 'done');

runMain(app, { signals });
```
