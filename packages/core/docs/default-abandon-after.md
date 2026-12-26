# DEFAULT_ABANDON_AFTER

The `abandonAfter` value that `scope` uses when the caller gives none.

```dts
export declare const DEFAULT_ABANDON_AFTER: number;
```

## Examples

`DEFAULT_ABANDON_AFTER` is the `abandonAfter` value of a `scope` without that option: `Infinity`. The scope then waits for the cleanup of its children as long as it takes. A value of 0 or less is a `RangeError` when the scope is built.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_ABANDON_AFTER, DEFAULT_ON_EXIT, op, run, scope } from '@better-effect/core';

assert.equal(DEFAULT_ABANDON_AFTER, Infinity);

const cleaned: string[] = [];
const worker = op('worker')(async (ctx) => {
  try {
    await ctx.sleep(60_000);
  } finally {
    await ctx.sleep(5, { signal: null });
    cleaned.push('worker');
  }
});
const parent = (abandonAfter: number) =>
  scope(
    async (group) => {
      group.spawn(worker);
      return 'done';
    },
    { onExit: DEFAULT_ON_EXIT, abandonAfter },
  );

assert.deepEqual(await run(parent(DEFAULT_ABANDON_AFTER)), { kind: 'ok', value: 'done' });
assert.deepEqual(cleaned, ['worker']);
assert.throws(() => parent(0), RangeError);
```
