# GATE_DEFAULTS

The default options of `gate`.

```dts
export declare const GATE_DEFAULTS: Readonly<Required<GateOptions>>;
```

## Examples

`gate` uses these values for each option that you leave out. The object is frozen, so no code can change the default for other callers.

```ts
import { strict as assert } from 'node:assert';
import { GATE_DEFAULTS, gate } from '@better-effect/sync';

assert.deepEqual(GATE_DEFAULTS, { startOpen: false });
assert.equal(Object.isFrozen(GATE_DEFAULTS), true);
assert.equal(gate().closed, !GATE_DEFAULTS.startOpen);
```
