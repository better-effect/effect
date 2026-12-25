# IdSource

A source of UUIDs and random bytes: the type of the `ids` dep of an op.

```dts
export interface IdSource {
    readonly randomUUID: () => string;
    readonly randomBytes: (length: number) => Uint8Array;
}
```

## Examples

An op that makes an ID declares `ids: IdSource` as a dep. The app runs it with `cryptoIds`:

```ts
import { strict as assert } from 'node:assert';
import { cryptoIds, op, run } from '@better-effect/core';
import type { IdSource } from '@better-effect/core';

const makeId = op<{ deps: { ids: IdSource } }>('makeId')(async ({ deps }) =>
  deps.ids.randomUUID(),
);

const result = await run(makeId, { ids: cryptoIds });

assert.equal(result.kind, 'ok');
assert.equal(result.kind === 'ok' && result.value.length, 36);
```

A test runs the same op with `fakeIds({ seed })` of `@better-effect/test` and gets the same ID each time.
