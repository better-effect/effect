# DEFAULT_IF_BUSY

The `ifBusy` value that `run` uses when the caller gives none.

```dts
export declare const DEFAULT_IF_BUSY = "replace";
```

## Examples

The default is `replace`: a second `run` on a busy key aborts the first task.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/kernel';
import { DEFAULT_IF_BUSY, taskMap } from '@better-effect/sync';

assert.equal(DEFAULT_IF_BUSY, 'replace');

const load = op('load')(async (ctx) => {
  await ctx.sleep(5);
  return 'loaded';
});

const outcome = await run(
  scope(async (s) => {
    using tasks = taskMap(s);
    const first = tasks.run('user', load);
    const second = tasks.run('user', load);
    return [await first.done, await second.done];
  }),
);

assert.ok(outcome.kind === 'ok');
const [older, newer] = outcome.value;
assert.equal(older?.kind, 'aborted');
assert.equal(newer?.kind, 'ok');
```
