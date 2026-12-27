# assertOk

Gives the value of a successful outcome, and throws an assertion error for any other outcome.

```dts
export declare function assertOk<A, E>(outcome: Result<A, E>): A;
```

## Examples

Take the value of an outcome that must be `ok`:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { assertOk } from '@better-effect/test';

const readPort = op('readPort')(async () => Promise.resolve(8080));
const port: number = assertOk(await run(readPort, {}));

assert.equal(port, 8080);
```

When the outcome is a failure, a defect or an abort, `assertOk` throws, and the message says what happened.
