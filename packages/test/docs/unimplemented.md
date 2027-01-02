# Unimplemented

The defect that a dep member throws when the test did not script it; `path` names the member.

```dts
export declare class Unimplemented extends Unimplemented_base<{
    readonly path: string;
    readonly message: string;
}> {
}
```

## Examples

The message names the member and the fix:

```ts
import { strict as assert } from 'node:assert';
import { Unimplemented, fakeDeps } from '@better-effect/test';

interface ClockDeps {
  readonly clock: { readonly today: () => string };
}

const deps = fakeDeps<ClockDeps>();

assert.throws(() => deps.clock.today(), Unimplemented);
assert.throws(() => deps.clock.today(), {
  path: 'clock.today',
  message: 'clock.today is not scripted. Fix: add clock.today to the object passed to fakeDeps',
});
```
