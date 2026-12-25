# CompatRuleName

The name of a rule that is generated from one row of the compat table.

```dts
export type CompatRuleName = 'no-legacy-sequential-concurrency' | 'no-legacy-airlock-no-retry' | 'no-legacy-build-not-retried' | 'no-legacy-fixed-window' | 'no-legacy-wire-tag' | 'no-legacy-tag-kind-codec' | 'no-legacy-unbounded-capacity' | 'no-legacy-unbounded-retry';
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import plugin from '@better-effect/lint';
import type { CompatRuleName, QualifiedRuleName } from '@better-effect/lint';

const piece: CompatRuleName = 'no-legacy-sequential-concurrency';
const id: QualifiedRuleName = `@better-effect/${piece}`;
const entry = { plugins: { '@better-effect': plugin }, rules: { [id]: 'warn' } };

console.log(Object.keys(entry.rules));
assert.deepEqual(Object.keys(entry.rules), [
  '@better-effect/no-legacy-sequential-concurrency',
]);
```
