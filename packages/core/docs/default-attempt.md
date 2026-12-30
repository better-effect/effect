# DEFAULT_ATTEMPT

The attempt number that an op sees when its run context gives none.

```dts
export declare const DEFAULT_ATTEMPT = 1;
```

## Examples

`DEFAULT_ATTEMPT` is the attempt number that an op sees in `ctx.attempt` when the run context has no `attempt`: `1`. A retry passes a higher number in the `attempt` field of the run context. The number must be a whole number of 1 or more; any other value makes the run end with a `RangeError` defect.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_ATTEMPT, op, run } from '@better-effect/core';

const attemptOf = op('attemptOf')(async (ctx) => ctx.attempt);

assert.equal(DEFAULT_ATTEMPT, 1);
assert.deepEqual(await run(attemptOf), { kind: 'ok', value: DEFAULT_ATTEMPT });
assert.deepEqual(await run(attemptOf, {}, { attempt: 3 }), { kind: 'ok', value: 3 });
const wrong = await run(attemptOf, {}, { attempt: 0 });
assert.ok(wrong.kind === 'defect' && wrong.defect instanceof RangeError);
```
