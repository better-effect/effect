# fakeIds

Makes an `IdSource` for tests: the same seed gives the same values in the same order.

```dts
export declare function fakeIds(options: FakeIdsOptions): IdSource;
```

## Examples

Give an op a new `fakeIds` source with the same seed in each run, and it makes the same UUID each time:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import type { IdSource } from '@better-effect/core';
import { expectOk, fakeIds } from '@better-effect/test';

const makeId = op<{ deps: { ids: IdSource } }>('makeId')(async ({ deps }) =>
  deps.ids.randomUUID(),
);

const first = expectOk(await run(makeId, { ids: fakeIds({ seed: 1 }) }));
const second = expectOk(await run(makeId, { ids: fakeIds({ seed: 1 }) }));

assert.equal(second, first);
```

`randomUUID` and `randomBytes` take their values from one stream, so the order of the calls decides the values. The values of one seed are stable within a major version. They are predictable: use `fakeIds` only in tests.
