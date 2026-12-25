# MemoPersistOptions

The store, namespace and validators of the persistent tier of `memo`.

```dts
export interface MemoPersistOptions<A, E> {
    readonly store: KeyValueStore<StoredEntry>;
    readonly namespace: string;
    readonly value: StandardSchemaLike<A>;
    readonly failure?: StandardSchemaLike<E>;
}
```

## Examples

Give `memo` a store, a namespace and a validator for the loaded value:

```ts
import { strict as assert } from 'node:assert';
import { memo } from '@better-effect/cache';
import type { MemoPersistOptions, StoredEntry } from '@better-effect/cache';
import { op, run } from '@better-effect/core';

const persist: MemoPersistOptions<string, never> = {
  store: new Map<string, StoredEntry>(),
  namespace: 'greetings',
  value: {
    '~standard': {
      version: 1,
      vendor: 'example',
      validate: (value) => (typeof value === 'string' ? { value } : { issues: ['not text'] }),
    },
  },
};

const greet = memo((name: string) => op('greet')(async () => `hello ${name}`), { persist });

assert.deepEqual(await run(greet('Ada')), { kind: 'ok', value: 'hello Ada' });
```
