# FailureClass

The type of any failure class, whatever arguments its constructor takes.

```dts
export type FailureClass = abstract new (...args: never[]) => unknown;
```

## Examples

`FailureClass` is the type of a value that is a class, whatever arguments its constructor takes. An abstract class is one too.

```ts
import { strict as assert } from 'node:assert';
import type { FailureClass } from '@better-effect/core';

const failureClass: FailureClass = TypeError;

assert.ok(new TypeError('not a number') instanceof failureClass);
```

A plain arrow function is not a class, so it does not compile:

```ts
import type { FailureClass } from '@better-effect/core';

// @ts-expect-error -- an arrow function has no construct signature
const failureClass: FailureClass = () => new TypeError('not a number');

console.log(typeof failureClass);
```
