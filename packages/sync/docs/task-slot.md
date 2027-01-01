# taskSlot

## `taskSlot`

Makes a task slot that starts its task in the given scope.

```dts
export declare function taskSlot<E, R>(scope: Scope<E, R>): TaskSlot<E, R>;
```

## `TaskSlot`

Runs one task at a time in a scope and aborts it when its block ends.

```dts
export interface TaskSlot<E, R> extends Disposable, Pick<TaskMap<E, R>, 'abort' | 'whenEmpty'> {
    readonly run: <A>(target: Op<A, E, R>, options?: TaskRunOptions) => Task<A, E>;
    readonly current: Task<unknown, E> | undefined;
}
```

## Examples

A search box holds one request. The second search aborts the first.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/kernel';
import { taskSlot } from '@better-effect/sync';

const search = (query: string) =>
  op('search')(async (ctx) => {
    await ctx.sleep(5);
    return `results for ${query}`;
  });

const outcome = await run(
  scope(async (s) => {
    using slot = taskSlot(s);
    const first = slot.run(search('ca'));
    const second = slot.run(search('cat'));
    return [await first.done, await second.done];
  }),
);

assert.ok(outcome.kind === 'ok');
const [older, newer] = outcome.value;
assert.equal(older?.kind, 'aborted');
assert.ok(newer?.kind === 'ok');
assert.equal(newer.value, 'results for cat');
```
