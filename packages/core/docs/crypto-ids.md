# cryptoIds

The `IdSource` of an app: random values of the platform `crypto`.

```dts
export declare const cryptoIds: IdSource;
```

## Examples

`cryptoIds` makes v4 UUIDs and random bytes. Wire it as the `ids` dep of an op in an app; a test wires `fakeIds` of `@better-effect/test` in its place.

```ts
import { strict as assert } from 'node:assert';
import { cryptoIds } from '@better-effect/core';

const id = cryptoIds.randomUUID();
const token = cryptoIds.randomBytes(16);

assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
assert.equal(token.length, 16);
```

A length that is negative or not a whole number is a mistake in the code: `randomBytes` throws a `RangeError`.
