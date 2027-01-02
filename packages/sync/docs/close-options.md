# CloseOptions

An optional close reason and the `discard` option (default: `false`) for dropping queued items.

```dts
export interface CloseOptions {
    readonly reason?: unknown;
    readonly discard?: boolean;
}
```

## Examples

The first close records the reason. A later close can still discard the queued items, which ends each waiting send with `false`.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const jobs = channel<number>(1);
await jobs.send(1);
const waiting = jobs.send(2);

assert.equal(jobs.close({ reason: 'shutdown' }), true);
assert.equal(jobs.close({ reason: 'later', discard: true }), false);
assert.equal(await waiting, false);
await jobs.done;
assert.equal(jobs.size, 0);
assert.equal(jobs.closeReason, 'shutdown');
```
