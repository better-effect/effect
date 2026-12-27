# GroupID

The id of the migration group that a mapping entry belongs to.

```dts
export type GroupID = `MG-${string}` | `OQ:D-${string}` | `OS-${string}` | `TL-${string}` | 'IL';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import type { GroupID } from '@better-effect/lint';

const groups: readonly GroupID[] = ['MG-5', 'TL-1', 'IL'];
const numbered = groups.filter((group) => group !== 'IL');

assert.deepEqual(numbered, ['MG-5', 'TL-1']);
```
