# GateOptions

The `startOpen` option (default: `false`) controls whether `gate` starts open.

```dts
export interface GateOptions {
    readonly startOpen?: boolean;
}
```

## Examples

`startOpen: true` makes a gate that lets waiters pass from the start. Use it for work that runs now and that you can pause later with `close()`. `gate` reads the option once, at the call.

```ts
import { strict as assert } from 'node:assert';
import { gate } from '@better-effect/sync';

const running = gate({ startOpen: true });

assert.equal(running.closed, false);
await running.wait();

running.close();
assert.equal(running.closed, true);
```
