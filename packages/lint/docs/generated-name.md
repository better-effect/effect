# GeneratedName

A name that a generated migration module exports.

```dts
export interface GeneratedName {
    readonly name: string;
    readonly module: GeneratedModuleID;
    readonly typeOnly: boolean;
}
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { GENERATED_NAMES } from '@better-effect/lint';
import type { GeneratedName } from '@better-effect/lint';

const flip: GeneratedName = { name: 'flip', module: 'src/migrated/flip.ts', typeOnly: false };

assert.deepEqual(
  GENERATED_NAMES.find((entry) => entry.name === 'flip'),
  flip,
);
```
