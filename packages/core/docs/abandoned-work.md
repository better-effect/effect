# AbandonedWork

The defect of a scope whose children still run when `abandonAfter` has passed.

```dts
export declare class AbandonedWork extends Error {
    readonly name: "AbandonedWork";
    readonly names: readonly string[];
    readonly ms: number;
    constructor(fields: {
        readonly names: readonly string[];
        readonly ms: number;
    });
}
```

## Examples

`AbandonedWork` is the defect of a scope that stopped waiting. The time of `abandonAfter` starts when the scope aborts its children. `names` holds the children that still run when the time is up, and `ms` holds the limit. The clock of this sample moves by the asked time at each sleep, so the sample does not wait.

```ts
import { strict as assert } from 'node:assert';
import { AbandonedWork, op, run, scope } from '@better-effect/core';
import type { Clock } from '@better-effect/core';

let time = 0;
const clock: Clock = {
  now: () => time,
  monotonic: () => time,
  sleep: async (ms) => {
    time += ms;
  },
};

const stuck = op('stuck')(async () => Promise.withResolvers<string>().promise);

const parent = scope(
  async (group) => {
    group.spawn(stuck);
    return 'done';
  },
  { abandonAfter: 100 },
);

assert.deepEqual(await run(parent, {}, { clock }), {
  kind: 'defect',
  defect: new AbandonedWork({ names: ['stuck'], ms: 100 }),
});
assert.equal(time, 100);
```
