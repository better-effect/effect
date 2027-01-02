# Item

A value a channel can carry: a primitive, an object or null, never undefined.

```dts
export type Item = string | number | boolean | bigint | symbol | object | null;
```

## Examples

`null` is an item. `undefined` only means that the queue has ended.

```ts
import { strict as assert } from 'node:assert';
import { channel } from '@better-effect/sync';

const notes = channel<string | null>(1);
await notes.send(null);

assert.equal(await notes.receive(), null);
notes.close();
assert.equal(await notes.receive(), undefined);
```
