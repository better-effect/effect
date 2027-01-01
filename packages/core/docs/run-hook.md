# RunHook

A function that runs around every named op and ends with the outcome of `next`.

```dts
export type RunHook = <A, E, R>(name: string, deps: R, ctx: RunContext, next: (deps: R, fields?: HookFields) => Promise<Ok<A> | Err<E>>) => Promise<Ok<A> | Err<E>>;
```

## Examples

`runHook` is a function that you set on a `RunContext`. It runs around every run of a named op: it gets the name of the op, its deps, the context and `next`, and it must end with the outcome of `next`. Without a `runHook` a run is as before.

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import type { RunHook } from '@better-effect/core';

const greet = op('greet')(async () => 'hello');
const seen: string[] = [];

const runHook: RunHook = async (name, deps, _ctx, next) => {
  seen.push(name);
  return next(deps);
};

const result = await run(greet, {}, { runHook });

assert.deepEqual(result, { kind: 'ok', value: 'hello' });
assert.deepEqual(seen, ['greet']);
```
