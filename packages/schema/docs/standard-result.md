# StandardResult

No summary yet.

```dts
export type StandardResult<Out> = {
    readonly value: Out;
    readonly issues?: undefined;
} | {
    readonly issues: readonly StandardIssue[];
};
```

## Examples

No examples yet.
