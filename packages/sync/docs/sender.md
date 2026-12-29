# Sender

Writes items into a channel and closes it.

```dts
export interface Sender<T extends Item> {
    readonly send: (value: T, options?: SendOptions) => Promise<boolean>;
    readonly trySend: (value: T) => boolean;
    readonly close: (options?: CloseOptions) => boolean;
    readonly closed: boolean;
    readonly closeReason: unknown;
}
```

## Examples

A producer needs only the sender view. After a close, each new send is refused.

```ts
import { strict as assert } from 'node:assert';
import { channel, type Sender } from '@better-effect/sync';

async function produce(jobs: Sender<number>): Promise<boolean> {
  await jobs.send(1);
  jobs.close();
  return jobs.send(2);
}

const queue = channel<number>(1);

assert.equal(await produce(queue), false);
assert.equal(await queue.receive(), 1);
assert.equal(await queue.receive(), undefined);
```
