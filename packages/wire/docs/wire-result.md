# WireResult

The return type of `wire`: a `Wiring`, or a `WireInputError` that names the factories with a problem.

```dts
export type WireResult<F> = [
    WireProblems<F>
] extends [
    never
] ? Wiring<F> : WireInputError<WireProblems<F>>;
```

## Examples

No examples yet.
