# NAME_LENGTH_RULE

The borrowed `id-length` rule of the polish loop, with the reviewed short names as its exceptions.

```dts
export declare const NAME_LENGTH_RULE: BorrowedRule;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { NAME_LENGTH_RULE } from '@better-effect/lint';

assert.equal(NAME_LENGTH_RULE.id, 'id-length');
assert.deepEqual(NAME_LENGTH_RULE.options, [
  { min: 2, exceptions: ['db', 'deps', 'ms', 'op'], properties: 'never' },
]);
```
