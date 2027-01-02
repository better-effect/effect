# DEFAULT_ON_EXIT

The `onExit` value that `scope` uses when the caller gives none.

```dts
export declare const DEFAULT_ON_EXIT = "abort";
```

## Examples

`DEFAULT_ON_EXIT` is the `onExit` value of a `scope` without that option: `'abort'`. The scope aborts the children that still run when its body returns, and then waits for them to stop.

```ts
import { strict as assert } from 'node:assert';
import { DEFAULT_ABANDON_AFTER, DEFAULT_ON_EXIT, op, run, scope } from '@better-effect/core';

assert.equal(DEFAULT_ON_EXIT, 'abort');

const stopped: string[] = [];
const poll = op('poll')(async (ctx) => {
  ctx.signal.addEventListener('abort', () => stopped.push('poll'));
  await ctx.sleep(60_000);
});
const parent = scope(
  async (group) => {
    group.spawn(poll);
    return 'done';
  },
  { onExit: DEFAULT_ON_EXIT, abandonAfter: DEFAULT_ABANDON_AFTER },
);

assert.deepEqual(await run(parent), { kind: 'ok', value: 'done' });
assert.deepEqual(stopped, ['poll']);
```
