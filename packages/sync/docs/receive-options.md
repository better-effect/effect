# ReceiveOptions

The abort signal of one receive.

```dts
export interface ReceiveOptions {
    readonly signal?: AbortSignal;
}
```

## Examples

An aborted receive rejects with `signal.reason` and takes no item.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const jobs = channel<number>(1);
const request = new AbortController();
const reason = new Error('the worker stopped');

const cancelled = jobs.receive({ signal: request.signal });
request.abort(reason);

await assert.rejects(cancelled, (error) => error === reason);
jobs.trySend(1);
assert.equal(await jobs.receive(), 1);
```
