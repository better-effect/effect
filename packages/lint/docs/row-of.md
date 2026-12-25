# rowOf

Finds the catalogue row of a rule by its id.

```dts
export declare function rowOf(id: string): CatalogueRow | undefined;
```

## Examples

`rowOf` looks up one rule of the lint catalogue by its id, without the plugin prefix. The row says, among other things, whether the rule has an automatic fix: `'fix'`, `'suggestion'` or `'none'`. An id that the catalogue does not hold gives `undefined`, so check the result before you read it.

```ts
import { strict as assert } from 'node:assert';
import { rowOf } from '@better-effect/lint';

const known = rowOf('no-floating-op');
console.log(known?.fix);
assert.equal(known?.fix, 'fix');

const missing = rowOf('no-such-rule');
console.log(missing);
assert.equal(missing, undefined);
```
