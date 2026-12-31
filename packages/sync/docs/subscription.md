# Subscription

Reads every message of a topic from its own position until it is disposed or the topic ends.

```dts
export interface Subscription<T extends Item> extends Pick<Receiver<T>, 'receive' | 'tryReceive' | 'tryReceiveAll'>, Disposable, AsyncIterable<T> {
    readonly size: number;
    readonly closeReason: unknown;
}
```

## Examples

Two subscriptions read the same messages. A disposed one no longer counts.

```ts
import { strict as assert } from 'node:assert';
import { topic } from '@better-effect/sync';

const events = topic<string>(2);
using first = events.subscribe();
const second = events.subscribe();
await events.publish('saved');

assert.equal(await first.receive(), 'saved');
assert.deepEqual(second.tryReceiveAll(), ['saved']);
second[Symbol.dispose]();
assert.equal(events.subscribers, 1);
```
