# gate

## `gate`

Makes a gate that is closed unless `startOpen` is true.

```dts
export declare function gate(options?: GateOptions): Gate;
```

## `Gate`

A latch: waiters pass while it is open and wait while it is closed.

```dts
export interface Gate {
    readonly open: () => void;
    readonly close: () => void;
    readonly pulse: () => void;
    readonly wait: (options?: GateWaitOptions) => Promise<void>;
    readonly closed: boolean;
}
```

## Examples

A new gate is closed. `open()` releases every waiter in arrival order, and later waits pass until `close()`. `pulse()` releases only the waiters that are present now, and it always leaves the gate closed, also when the gate was open.

```ts
import { strict as assert } from 'node:assert';
import { gate } from '@better-effect/sync';

const ready = gate();
const jobs: string[] = [];

async function takeJob(): Promise<string | undefined> {
  await ready.wait();
  return jobs.shift();
}

const taken = takeJob();
jobs.push('send the invoice');
ready.open();

assert.equal(await taken, 'send the invoice');
assert.equal(ready.closed, false);

ready.pulse();
assert.equal(ready.closed, true);
```

`wait` rejects with `signal.reason` when its signal aborts. The other waiters stay, and the gate does not change. A signal that is already aborted rejects at once, also on an open gate.

```ts
import { strict as assert } from 'node:assert';
import { gate } from '@better-effect/sync';

const ready = gate();
const request = new AbortController();
const reason = new Error('the client went away');

const cancelled = ready.wait({ signal: request.signal });
const other = ready.wait();
request.abort(reason);

await assert.rejects(cancelled, (error) => error === reason);
assert.equal(ready.closed, true);

ready.pulse();
await other;
```
