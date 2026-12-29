# topic

## `topic`

Makes a broadcast topic whose subscriptions each hold at most `capacity` live messages.

```dts
export declare function topic<T extends Item>(capacity: number, options?: TopicOptions): Topic<T>;
```

## `Topic`

Sends each message to all of its subscriptions.

```dts
export interface Topic<T extends Item> {
    readonly publish: (value: T, options?: PublishOptions) => Promise<boolean>;
    readonly tryPublish: (value: T) => boolean;
    readonly subscribe: () => Subscription<T>;
    readonly subscribers: number;
    readonly capacity: number;
    readonly closed: boolean;
    readonly closeReason: unknown;
    readonly done: Promise<void>;
    readonly close: (options?: CloseOptions) => boolean;
}
```

## Examples

A subscription that starts late reads the last price first. After the close, its loop ends.

```ts
import { strict as assert } from 'node:assert';
import { topic } from '@better-effect/sync';

const prices = topic<number>(4, { replay: 1 });
await prices.publish(100);
await prices.publish(101);

using late = prices.subscribe();
prices.close({ reason: 'deploy' });
const seen: number[] = [];
for await (const price of late) seen.push(price);

assert.deepEqual(seen, [101]);
assert.equal(late.closeReason, 'deploy');
```
