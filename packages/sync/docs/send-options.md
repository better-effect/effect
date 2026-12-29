# SendOptions

The abort signal of one send.

```dts
export interface SendOptions {
    readonly signal?: AbortSignal;
}
```

## Examples

An aborted send rejects with `signal.reason`. Its item is never delivered, and the queued items stay.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const jobs = channel<number>(1);
await jobs.send(1);
const request = new AbortController();
const reason = new Error('the client went away');

const blocked = jobs.send(2, { signal: request.signal });
request.abort(reason);

await assert.rejects(blocked, (error) => error === reason);
assert.deepEqual(jobs.tryReceiveAll(), [1]);
```
