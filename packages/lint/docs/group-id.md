# GroupID

The id of the migration group that a mapping entry belongs to.

```dts
export type GroupID = `MG-${string}` | `OQ:D-${string}` | `OS-${string}` | `TL-${string}` | 'IL' | 'il';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { MAPPING } from '@better-effect/lint';
import type { GroupID } from '@better-effect/lint';

const group: GroupID = 'IL';
const entries = MAPPING.filter((entry) => entry.group === group);

assert.ok(entries.length > 0);
```
