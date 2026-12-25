# FactoryError

The type of the failures that one factory can end the build with.

```dts
export type FactoryError<Fn> = Fn extends (deps: never, context: infer C) => unknown ? unknown extends C ? never : C extends FactoryContext<infer E> ? E : never : never;
```

## Examples

`FactoryError<Fn>` is the type of the failure that the factory `Fn` ends the build with: the `E` of its `FactoryContext<E>` parameter. It is `never` when the factory has no such parameter or its `FactoryContext` has no failure type. `WireErrors` of a wiring is the union of the `FactoryError` of its factories.

The sample reads the type of a factory that can fail and of one that cannot:

```ts
import { strict as assert } from 'node:assert';
import { NamedError, run } from '@better-effect/core';
import { wire } from '@better-effect/wire';
import type { FactoryContext, FactoryError } from '@better-effect/wire';

class ConfigInvalid extends NamedError('ConfigInvalid')<{ readonly field: string }> {}

const config = (_deps: object, { fail }: FactoryContext<ConfigInvalid>) =>
  fail(new ConfigInvalid({ field: 'PORT' }));

const port = (): number => 8080;

type ConfigFailure = FactoryError<typeof config>;
type PortFailure = FactoryError<typeof port>;

const sameType: [ConfigFailure] extends [ConfigInvalid] ? true : false = true;
const reverseType: [ConfigInvalid] extends [ConfigFailure] ? true : false = true;
const noFailure: [PortFailure] extends [never] ? true : false = true;

const result = await run(wire({ config }));

assert.equal(sameType && reverseType && noFailure, true);
assert.equal(result.kind === 'failure' && result.error instanceof ConfigInvalid, true);
```
