# TaskRunOptions

The options of `TaskMap.run` and `TaskSlot.run`.

```dts
export interface TaskRunOptions {
    readonly ifBusy?: 'replace' | 'skip';
    readonly signal?: AbortSignal;
}
```

## Examples

`ifBusy: 'skip'` keeps a running refresh. The second task does not start, and its handle ends as `aborted`.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/kernel';
import { taskSlot } from '@better-effect/sync';

let started = 0;

const refresh = op('refresh')(async (ctx) => {
  started += 1;
  await ctx.sleep(5);
  return 'fresh';
});

const outcome = await run(
  scope(async (s) => {
    using slot = taskSlot(s);
    const first = slot.run(refresh);
    const second = slot.run(refresh, { ifBusy: 'skip' });
    return [await first.done, await second.done];
  }),
);

assert.ok(outcome.kind === 'ok');
const [running, skipped] = outcome.value;
assert.equal(running?.kind, 'ok');
assert.equal(skipped?.kind, 'aborted');
assert.equal(started, 1);
```
