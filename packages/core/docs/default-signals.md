# DEFAULT_SIGNALS

The signals that `runMain` listens to when the options have no `signals`.

```dts
export declare const DEFAULT_SIGNALS: readonly MainSignal[];
```

## Examples

`DEFAULT_SIGNALS` is the list of signals that `runMain` listens to when the options have no `signals`: `['SIGINT', 'SIGTERM']`. The list is frozen. To listen to one more signal, spread it into a new list.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_SIGNALS, op, runMain } from '@better-effect/core';

assert.deepEqual(DEFAULT_SIGNALS, ['SIGINT', 'SIGTERM']);
assert.equal(Object.isFrozen(DEFAULT_SIGNALS), true);

const app = op('app')(async () => 'done');

runMain(app, { signals: [...DEFAULT_SIGNALS, 'SIGHUP'] });
```
