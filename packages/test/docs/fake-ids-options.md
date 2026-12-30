# FakeIdsOptions

The options of `fakeIds`: the seed that decides the values.

```dts
export interface FakeIdsOptions {
    readonly seed: number;
}
```

## Examples

`seed` is a safe integer. Two different seeds give different values:

```ts
import { strict as assert } from 'node:assert';
import { fakeIds } from '@better-effect/test';
import type { FakeIdsOptions } from '@better-effect/test';

const firstUser: FakeIdsOptions = { seed: 1 };
const secondUser: FakeIdsOptions = { seed: 2 };

assert.notEqual(fakeIds(firstUser).randomUUID(), fakeIds(secondUser).randomUUID());
```

`fakeIds` reads `seed` once. A seed that is not a safe integer, such as `1.5`, is a `RangeError`.
