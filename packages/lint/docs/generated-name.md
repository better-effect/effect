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
import type { GeneratedName } from '@better-effect/lint';

const flip: GeneratedName = { name: 'flip', module: 'src/migrated/flip.ts', typeOnly: false };

const labelOf = ({ name, module }: GeneratedName): string => `${name} from ${module}`;

assert.equal(labelOf(flip), 'flip from src/migrated/flip.ts');
```
