# MainOptions

The options of `runMain`, which it reads once at the call.

```dts
export interface MainOptions<A, E, R> {
    readonly deps?: R;
    readonly context?: MainContext;
    readonly exitCode?: (failure: E) => number;
    readonly report?: false | ((result: Result<A, E>) => void);
    readonly onShutdown?: () => void | PromiseLike<void>;
    readonly exitTimeout?: number;
    readonly signals?: readonly MainSignal[] | {
        readonly once: readonly MainSignal[];
    };
}
```

## Examples

`MainOptions<A, E, R>` is the options object of `runMain` for an op that gives `A`, fails with `E` and needs the deps `R`. Every field is optional: `deps`, `context`, `exitCode`, `report`, `onShutdown`, `exitTimeout` and `signals`. The page of `runMain` gives the default and the meaning of each field.

The sample sets `onShutdown` and `report` and checks the order of the steps: the op runs, then `onShutdown`, then `report`.

```ts
import { strict as assert } from 'node:assert';
import { op, runMain } from '@better-effect/core';
import type { MainOptions } from '@better-effect/core';

const steps: string[] = [];

const app = op('app')(async () => {
  steps.push('run');
  return 'done';
});

const options: MainOptions<string, never, object> = {
  onShutdown: () => {
    steps.push('shutdown');
  },
  report: (result) => {
    assert.deepEqual(result, { kind: 'ok', value: 'done' });
    assert.deepEqual(steps, ['run', 'shutdown']);
  },
  signals: { once: ['SIGINT', 'SIGTERM'] },
};

runMain(app, options);
```
