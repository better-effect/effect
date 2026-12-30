# TestAssertionError

The error that `assertOk` and `assertFailure` throw; a test runner prints its fields as a diff.

```dts
export interface TestAssertionError extends Error {
    readonly actual: unknown;
    readonly expected: unknown;
    readonly name: 'AssertionError';
    readonly operator: 'assertOk' | 'assertFailure';
}
```

## Examples

The fields say what the test got, what it expected and which assertion failed:

```ts
import { strict as assert } from 'node:assert';
import { assertOk } from '@better-effect/test';
import type { TestAssertionError } from '@better-effect/test';

const outcome = { kind: 'failure', error: 'offline' } as const;
const thrown: Pick<TestAssertionError, 'name' | 'operator'> = {
  name: 'AssertionError',
  operator: 'assertOk',
};

assert.throws(() => assertOk(outcome), {
  ...thrown,
  actual: outcome,
  expected: { kind: 'ok' },
});
```

- `actual` is the outcome that the test passed. `cause` is the failure, the defect or the abort reason in it.
- `TestAssertionError` is a type and no class. To recognise the error, compare its `name` with `AssertionError`.
