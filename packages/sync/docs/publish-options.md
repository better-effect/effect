# PublishOptions

The abort signal of one publish.

```dts
export interface PublishOptions {
    readonly signal?: AbortSignal;
}
```

## Examples

Abort a publish that waits for room. Its message reaches nobody.

```ts
import { strict as assert } from 'node:assert';
import { topic } from '@better-effect/sync';

const jobs = topic<string>(1);
using sub = jobs.subscribe();
await jobs.publish('first');

const controller = new AbortController();
const waiting = jobs.publish('second', { signal: controller.signal });
controller.abort(new Error('timed out'));

await assert.rejects(waiting, /timed out/u);
assert.deepEqual(sub.tryReceiveAll(), ['first']);
```
