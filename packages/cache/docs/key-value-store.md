# KeyValueStore

The key-value port that holds state outside the process, such as a `Map` or a Keyv instance.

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
import type { KeyValueStore } from '@better-effect/cache';

const store: KeyValueStore<string> = new Map<string, string>();

await store.set('greeting', 'hello');

assert.equal(await store.get('greeting'), 'hello');
```
