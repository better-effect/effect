# FactoryContext

The second argument of a factory: the abort signal of the build, `use` to run an op and `fail` to end the build with a typed failure.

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

Write a callable member of your own context type in the same way as `fail` and `use`. Declare a class with the method, and read the type of the member from it:

```ts
import { strict as assert } from 'node:assert';
import { NamedError } from '@better-effect/core';

class PortInvalid extends NamedError('PortInvalid')<{ readonly port: number }> {}

declare class StepMethods<E> {
  fail(error: E): never;
}

interface StepContext<E = never> {
  readonly fail: StepMethods<E>['fail'];
}

type Step = (context: StepContext) => string;

const readPort: Step = ({ fail }: StepContext<PortInvalid>) => fail(new PortInvalid({ port: -1 }));

const context: StepContext = {
  fail: (error: Error) => {
    throw error;
  },
};

assert.throws(() => readPort(context), PortInvalid);
```

`readPort` names the failure that it can end with, and it is still a `Step`. This works because TypeScript compares the parameters of a method in both directions. `declare class` emits no JavaScript.

Use this form only when functions with different failure types must fit one type. In every other case a plain property is enough, and it is checked more strictly: `readonly fail: (error: E) => never`.

Two other forms do not pass the lint rules of this repository:

- `(this: void, error: E) => never` is reported by `no-invalid-void-type`.
- `fail(error: E): never` in an interface or in a type literal is reported by `method-signature-style`.
