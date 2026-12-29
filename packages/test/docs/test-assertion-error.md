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

No examples yet.
