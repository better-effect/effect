# FakeDepsInput

What `fakeDeps` accepts: any subset of the deps, and for each port only the members a test needs.

```dts
export type FakeDepsInput<D> = {
    readonly [K in keyof D]?: D[K] extends (...args: never) => unknown ? D[K] : D[K] extends object ? Partial<D[K]> : D[K];
};
```

## Examples

Each dep is optional, and so is each member of a port:

```ts
import { strict as assert } from 'node:assert';
import { fakeDeps } from '@better-effect/test';
import type { FakeDepsInput } from '@better-effect/test';

interface ShopDeps {
  readonly region: string;
  readonly users: { readonly count: () => number; readonly clear: () => void };
}

const scripted: FakeDepsInput<ShopDeps> = { users: { count: () => 2 } };

assert.equal(fakeDeps<ShopDeps>(scripted).users.count(), 2);
```
