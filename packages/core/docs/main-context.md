# MainContext

The context fields that `runMain` gives to every op of the program.

```dts
export type MainContext = Omit<RunContext, 'signal' | 'shutdown' | 'waitUntil' | 'detachGraceMs'>;
```

## Examples

`MainContext` is the context that `runMain` gives to every op of the program: `runHook`, `clock`, `random`, `attempt` and a field that a package adds to `RunContext`. The keys that stay with `runMain` are not in the type: `signal`, `shutdown`, `waitUntil` and `detachGraceMs`.

```ts
import { strict as assert } from 'node:assert';
import { op, runMain } from '@better-effect/core';
import type { RunHook } from '@better-effect/core';

const names: string[] = [];

const greet = op('greet')(async () => 'hello');
const program = op('program')(async (ctx) => ctx.use(greet));

const runHook: RunHook = async (name, deps, _ctx, next) => {
  names.push(name);
  return next(deps);
};

runMain(program, {
  context: { runHook },
  report: (result) => {
    assert.deepEqual(result, { kind: 'ok', value: 'hello' });
    console.log(names.join(' > '));
  },
});
```

A literal that names a key of `runMain` does not compile:

```ts
import type { MainContext } from '@better-effect/core';

// @ts-expect-error -- signal stays with runMain
const context: MainContext = { signal: new AbortController().signal };

console.log(Object.keys(context).length);
```
