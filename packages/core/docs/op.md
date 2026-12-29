# op

## `op`

Makes a named op from an async body that gets its deps and its context.

```dts
export declare function op<Spec extends OpSpec = {}>(name: string): <A>(body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>>;
```

## `Op`

No summary yet.

```dts
export type Op<A, E = never, R = {}> = (deps: R, ctx?: RunContext) => Promise<Result<A, E>>;
```

## Examples

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';

const greet = op('greet')(async () => 'hello');
assert.deepEqual(await run(greet), { kind: 'ok', value: 'hello' });
```
