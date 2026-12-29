# Receiver

Reads items from a channel until the queue ends.

```dts
export interface Receiver<T extends Item> extends AsyncIterable<T> {
    readonly receive: (options?: ReceiveOptions) => Promise<T | undefined>;
    readonly tryReceive: () => T | undefined;
    readonly tryReceiveAll: (options?: TryReceiveAllOptions) => T[];
    readonly size: number;
    readonly done: Promise<void>;
    readonly closed: boolean;
    readonly closeReason: unknown;
}
```

## Examples

A consumer needs only the receiver view. It takes a bounded batch and sees `undefined` at the end.

```ts
import { strict as assert } from 'node:assert';
import { channel, type Receiver } from '@better-effect/sync';

async function consume(jobs: Receiver<number>): Promise<number[]> {
  const batch = jobs.tryReceiveAll({ max: 2 });
  assert.equal(await jobs.receive(), undefined);
  return batch;
}

const queue = channel<number>(2);
queue.trySend(1);
queue.trySend(2);
queue.close();

assert.deepEqual(await consume(queue), [1, 2]);
```
