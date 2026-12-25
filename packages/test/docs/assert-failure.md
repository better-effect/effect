# assertFailure

Gives the typed failure with the expected name, and throws an assertion error for any other outcome.

```dts
export declare function assertFailure<A, E, T extends NameOf<E>>(outcome: Result<A, E>, tag: T): Extract<E, {
    readonly name: T;
}>;
```

## Examples

Name the failure that you expect as the second argument, and read its own fields from the result:

```ts
import { strict as assert } from 'node:assert';
import { NamedError, op, run } from '@better-effect/core';
import { assertFailure } from '@better-effect/test';

class NotFound extends NamedError('NotFound')<{ readonly id: string }> {}
class Busy extends NamedError('Busy') {}

const load = op<{ errors: NotFound | Busy }>('load')((ctx) =>
  ctx.fail(new NotFound({ id: 'user-1' })),
);
const failure = assertFailure(await run(load, {}), 'NotFound');
const id: string = failure.id;

assert.equal(id, 'user-1');
```

The name narrows the type: `failure` is a `NotFound`, so `id` needs no cast. A name that the op cannot fail with does not compile.
