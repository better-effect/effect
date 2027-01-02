# GeneratedModuleID

The path of a module that the migration generates in the project.

```dts
export type GeneratedModuleID = 'airlocks/unknown.ts' | 'src/migrated/flip.ts' | 'src/migrated/duration.ts' | 'src/migrated/log.ts';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { GENERATED_NAMES } from '@better-effect/lint';
import type { GeneratedModuleID } from '@better-effect/lint';

const id: GeneratedModuleID = 'airlocks/unknown.ts';
const names = GENERATED_NAMES.filter((entry) => entry.module === id).map((entry) => entry.name);

assert.deepEqual(names, ['UnknownFailure']);
```
