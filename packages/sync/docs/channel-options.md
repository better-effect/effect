# ChannelOptions

Optional overflow and hand-off settings, with `newest` for migrated Effect code only.

```dts
export interface ChannelOptions {
    readonly overflow?: Overflow;
    readonly handOff?: HandOff;
}
```

## Examples

Under `wait`, a third send into a queue of two waits for a free slot.

```ts
import { strict as assert } from 'node:assert';
import { channel, type ChannelOptions } from '@better-effect/sync';

const options: ChannelOptions = { overflow: 'wait' };
const jobs = channel<number>(2, options);
await jobs.send(1);
await jobs.send(2);
const third = jobs.send(3);

assert.equal(jobs.size, 2);
assert.equal(jobs.tryReceive(), 1);
assert.equal(await third, true);
```

The option `handOff: 'newest'` is for migrated Effect code only.
