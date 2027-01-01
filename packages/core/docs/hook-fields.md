# HookFields

The context fields that a `runHook` can change for the op it runs around.

```dts
export type HookFields = Omit<RunContext, 'runHook' | 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'>;
```

## Examples

`HookFields` is the part of a context that a hook may set when it calls `next(deps, fields)`: `attempt`, `clock`, `random` and a field that a package adds to `RunContext`. The keys that stay the caller's are not in the type: `runHook`, `signal`, `shutdown`, `waitUntil` and `detachGraceMs`.

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import type { RunHook } from '@better-effect/core';

const tries = op('tries')(async (ctx) => ctx.attempt);

const runHook: RunHook = async (_name, deps, _ctx, next) => next(deps, { attempt: 5 });

const result = await run(tries, {}, { runHook });

assert.deepEqual(result, { kind: 'ok', value: 5 });
```

A literal that names a key of the caller does not compile:

```ts
import type { HookFields } from '@better-effect/core';

// @ts-expect-error -- `signal` stays the caller's
const fields: HookFields = { signal: new AbortController().signal };

console.log(Object.keys(fields).length);
```
