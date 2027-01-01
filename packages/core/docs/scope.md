# scope

## `scope`

Runs a body that can spawn children, and waits for them before it ends unless `abandonAfter` passes first.

```dts
export declare function scope<A, E = never, R = {}>(body: (s: Scope<E, R>) => Promise<A>, options?: ScopeOptions): Op<A, E, R>;
```

## `Scope`

The argument of a `scope` body: it starts children and aborts them.

```dts
export interface Scope<E, R> {
    readonly spawn: <A>(op: Op<A, E, R>, options?: SpawnOptions) => Task<A, E>;
    readonly abort: (reason?: unknown) => Promise<void>;
    readonly size: number;
    readonly signal: AbortSignal;
}
```

## Examples

`scope` gives its body a group that spawns children. With `onExit: 'join'` the scope waits until each child ends by itself. The `done` promise of a task gives the result of its child, so the results stand in spawn order, whichever child ends first.

```ts
import { strict as assert } from 'node:assert';
import { op, run, scope } from '@better-effect/core';

const load = (id: string, ms: number) =>
  op('load')(async (ctx) => {
    await ctx.sleep(ms);
    return id;
  });

const loadAll = scope(
  async (group) => {
    const tasks = [load('a', 3), load('b', 2), load('c', 1)].map((child) => group.spawn(child));
    return Promise.all(tasks.map(async (task) => task.done));
  },
  { onExit: 'join' },
);

assert.deepEqual(await run(loadAll), {
  kind: 'ok',
  value: [
    { kind: 'ok', value: 'a' },
    { kind: 'ok', value: 'b' },
    { kind: 'ok', value: 'c' },
  ],
});
```
