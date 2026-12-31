# channel

## `channel`

Makes a bounded queue that stores at most `capacity` items.

```dts
export declare function channel<T extends Item>(capacity: number, options?: ChannelOptions): Channel<T>;
```

## `Channel`

A bounded queue with a fixed capacity, a sender and a receiver.

```dts
export interface Channel<T extends Item> extends Sender<T>, Receiver<T> {
    readonly capacity: number;
}
```

## Examples

A producer closes the queue in `finally` with a reason. The consumer reads the accepted jobs in order, and the loop ends when the queue is drained.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const invoices = channel<string>(2);

async function produce(): Promise<void> {
  try {
    for (const invoice of ['first', 'second', 'third']) await invoices.send(invoice);
  } finally {
    invoices.close({ reason: 'batch finished' });
  }
}

const producing = produce();
const taken: string[] = [];
for await (const invoice of invoices) taken.push(invoice);
await producing;
await invoices.done;

assert.deepEqual(taken, ['first', 'second', 'third']);
assert.equal(invoices.closeReason, 'batch finished');
```

The option `handOff: 'newest'` is for migrated Effect code only.
