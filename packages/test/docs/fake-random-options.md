# FakeRandomOptions

The options of `fakeRandom`: the seed that selects the sequence.

```dts
export interface FakeRandomOptions {
    readonly seed: string | number;
}
```

## Examples

A number seed is read as its text:

```ts
import { strict as assert } from 'node:assert';
import { fakeRandom } from '@better-effect/test';
import type { FakeRandomOptions } from '@better-effect/test';

const byNumber: FakeRandomOptions = { seed: 1 };
const byText: FakeRandomOptions = { seed: '1' };

assert.equal(fakeRandom(byNumber)(), fakeRandom(byText)());
```

`fakeRandom` reads `seed` once. A seed that is not a string and not a finite number, such as `NaN`, is a `RangeError`.
