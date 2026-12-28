# BatchLoader

The function that loads the values of many keys in one call.

```dts
export type BatchLoader<K, V, E> = (keys: readonly K[], context: BatchLoaderContext) => PromiseLike<BatchLoaderResult<V, E>>;
```

## Examples

A loader answers a missing key with `err`. Only the callers of that key fail:

```ts
import { strict as assert } from 'node:assert';
import { NamedError, err, ok, run } from '@better-effect/core';
import { batch } from '@better-effect/cache';
import type { BatchLoader } from '@better-effect/cache';

class NotFound extends NamedError('NotFound')<{ readonly id: number }> {}

const names = new Map([[1, 'Ada']]);

const loadNames: BatchLoader<number, string, NotFound> = async (ids) =>
  ids.map((id) => {
    const name = names.get(id);
    return name === undefined ? err(new NotFound({ id })) : ok(name);
  });

const getName = batch(loadNames);
const [found, missing] = await Promise.all([run(getName(1)), run(getName(2))]);

assert.deepEqual(found, { kind: 'ok', value: 'Ada' });
assert.equal(missing.kind === 'failure' && missing.error.id, 2);
```
