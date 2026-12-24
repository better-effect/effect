# FactoryContext

No summary yet.

```dts
export interface FactoryContext<E = never> {
    readonly signal: AbortSignal;
    readonly fail: Bivariant<E>['fail'];
    readonly use: Bivariant<E>['use'];
}
```

## Examples

`FactoryContext<E>` is the second argument of a factory that you pass to `wire`. Its method `use` runs an op and gives the value of the op, its method `fail` ends the build with a failure of type `E`, and `signal` is the abort signal of the build.

A factory reads a dep with `use`:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import type { FactoryContext } from '@better-effect/wire';

const readPort = op('readPort')(async () => 8080);

const app = wire({
  port: async (_deps: object, { use }: FactoryContext) => use(readPort),
});

const result = await run(app);

assert.deepEqual(result, { kind: 'ok', value: { port: 8080 } });
```

A factory ends the build with a typed failure through `fail`:

```ts
import { strict as assert } from 'node:assert';
import { NamedError, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import type { FactoryContext } from '@better-effect/wire';

class ConfigInvalid extends NamedError('ConfigInvalid')<{ readonly field: string }> {}

const failure = new ConfigInvalid({ field: 'PORT' });

const app = wire({
  config: (_deps: object, { fail }: FactoryContext<ConfigInvalid>) => fail(failure),
});

const result = await run(app);

assert.equal(result.kind, 'failure');
assert.equal(result.kind === 'failure' && result.error, failure);
```
