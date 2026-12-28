# fakeRandom

Makes a repeatable random source for the `random` run option; not for security.

```dts
export declare function fakeRandom(options: FakeRandomOptions): () => number;
```

## Examples

Two runs with the same seed draw the same numbers:

```ts
import { strict as assert } from 'node:assert';
import { op, run } from '@better-effect/core';
import { assertOk, fakeRandom } from '@better-effect/test';

const roll = op('roll')(async (ctx) => Math.floor(ctx.random() * 6) + 1);

const first = assertOk(await run(roll, {}, { random: fakeRandom({ seed: 1 }) }));
const second = assertOk(await run(roll, {}, { random: fakeRandom({ seed: 1 }) }));

assert.equal(second, first);
```

- Within one version of `@better-effect/test`, the same seed gives the same sequence.
- The values may change between releases, so do not snapshot raw values.
- Two different seeds can give the same sequence.
- `fakeRandom` is not for security. Use `crypto.getRandomValues` for anything secret.
