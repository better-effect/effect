# WireResult

The type that `wire` returns: a `Wiring` when the factories fit together, or a `WireInputError` when they do not.

```dts
export type WireResult<F> = [
    WireProblems<F>
] extends [
    never
] ? Wiring<F> : WireInputError<WireProblems<F>>;
```

## Examples

No examples yet.
