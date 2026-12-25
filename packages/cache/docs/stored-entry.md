# StoredEntry

One outcome that `memo` writes to a persistent store, with the time when it expires.

```dts
export type StoredEntry = {
    readonly kind: 'ok';
    readonly value: unknown;
    readonly expiresAt: number | null;
} | {
    readonly kind: 'failure';
    readonly error: unknown;
    readonly expiresAt: number | null;
};
```

## Examples

An entry that never expires has `null` as its `expiresAt`:

```ts
import { strict as assert } from 'node:assert';
import type { StoredEntry } from '@better-effect/cache';

const entry: StoredEntry = { kind: 'ok', value: 'hello', expiresAt: null };

assert.equal(entry.kind, 'ok');
assert.equal(entry.expiresAt, null);
```
