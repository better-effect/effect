# GeneratedModuleID

The path of a module that the migration generates in the project.

```dts
export type GeneratedModuleID = 'airlocks/unknown.ts' | 'src/migrated/flip.ts' | 'src/migrated/duration.ts' | 'src/migrated/log.ts' | 'src/migrated/rational.ts';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import type { GeneratedModuleID } from '@better-effect/lint';

const contents: Readonly<Record<GeneratedModuleID, string>> = {
  'airlocks/unknown.ts': 'the error for an unknown failure',
  'src/migrated/flip.ts': 'the flip helper',
  'src/migrated/duration.ts': 'the duration parser',
  'src/migrated/log.ts': 'the console logger',
  'src/migrated/rational.ts': 'exact fractions',
};

assert.equal(contents['src/migrated/flip.ts'], 'the flip helper');
```
