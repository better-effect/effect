# TopicOptions

How a full subscription treats the next message, and how many past messages a new one gets.

```dts
export interface TopicOptions {
    readonly overflow?: Overflow;
    readonly replay?: number;
}
```

## Examples

A full `slide` subscription keeps the newest message. A late subscription gets the replayed one.

```ts
import { strict as assert } from 'node:assert';
import { topic } from '@better-effect/sync';

const levels = topic<number>(1, { overflow: 'slide', replay: 1 });
using early = levels.subscribe();
await levels.publish(1);
await levels.publish(2);
using late = levels.subscribe();

assert.deepEqual(early.tryReceiveAll(), [2]);
assert.deepEqual(late.tryReceiveAll(), [2]);
```
