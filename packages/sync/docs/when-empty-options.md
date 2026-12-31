# WhenEmptyOptions

The options of `TaskMap.whenEmpty` and `TaskSlot.whenEmpty`.

```dts
export interface WhenEmptyOptions {
    readonly signal?: AbortSignal;
}
```

## Examples

An abort of the `signal` ends only the wait. The task goes on.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/kernel';
import { taskSlot } from '@better-effect/sync';

const save = op('save')(async (ctx) => {
  await ctx.sleep(5);
  return 'saved';
});

const outcome = await run(
  scope(async (s) => {
    using slot = taskSlot(s);
    const task = slot.run(save);
    const request = new AbortController();
    const waiting = slot.whenEmpty({ signal: request.signal });
    const reason = new Error('the client went away');
    request.abort(reason);
    await assert.rejects(waiting, (error) => error === reason);
    return await task.done;
  }),
);

assert.ok(outcome.kind === 'ok');
assert.equal(outcome.value.kind, 'ok');
```
