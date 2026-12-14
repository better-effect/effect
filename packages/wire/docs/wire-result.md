# WireResult

No summary yet.

```dts
export type WireResult<F> = [
    WireProblems<F>
] extends [
    never
] ? Wiring<F> : WireInputError<WireProblems<F>>;
```

## Examples

No examples yet.
