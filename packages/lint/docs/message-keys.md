# MESSAGE_KEYS

The mapping entry that each migration rule message belongs to.

```dts
export declare const MESSAGE_KEYS: Readonly<Record<`${RuleID}/${string}`, string>>;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { MESSAGE_KEYS } from '@better-effect/lint';

assert.equal(MESSAGE_KEYS['migrate-pipe/autoPipe'], 'Function.pipe');
```
