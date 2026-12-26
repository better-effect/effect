# KeyValueStore

The key-value port that a shared store fits, such as a `Map` or a Keyv instance.

```dts
export interface KeyValueStore<V = unknown> {
    readonly get: (key: string) => V | undefined | PromiseLike<V | undefined>;
    readonly set: (key: string, value: V, ttl?: number) => unknown;
    readonly delete: (key: string) => unknown;
}
```

## Examples

A `Map` fits the port as it is:

```ts
import { strict as assert } from 'node:assert';
import type { KeyValueStore } from '@better-effect/core';

const visits: KeyValueStore<number> = new Map<string, number>();

await visits.set('home', 3);

assert.equal(await visits.get('home'), 3);
```
