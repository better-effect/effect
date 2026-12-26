# GateWaitOptions

The options of `Gate.wait`.

```dts
export interface GateWaitOptions {
    readonly signal?: AbortSignal;
}
```

## Examples

Pass a `signal` to stop a wait. When the signal aborts, the wait rejects with `signal.reason` and leaves the gate.

```ts
import { strict as assert } from 'node:assert';
import { gate } from '@better-effect/sync';

const ready = gate();
const request = new AbortController();

const waiting = ready.wait({ signal: request.signal });
request.abort('cancelled by the user');

await assert.rejects(waiting, (reason) => reason === 'cancelled by the user');
```
