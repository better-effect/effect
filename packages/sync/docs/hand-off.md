# HandOff

Which send a waiting receiver takes, with `newest` for migrated Effect code only.

```dts
export type HandOff = 'first' | 'newest';
```

## Examples

The default `'first'` gives a waiting receiver the first send. The value `'newest'` is for migrated Effect code only. It needs capacity 0 and `slide`, and a later send replaces the item until the receiver resumes.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const latest = channel<number>(0, { overflow: 'slide', handOff: 'newest' });
const next = latest.receive();
latest.trySend(1);
latest.trySend(2);

assert.equal(await next, 2);
```
