# FormatIssuesOptions

The options of `formatIssues`: whether each line also shows the value that was found in the input.

```dts
export type FormatIssuesOptions = {
    readonly includeInput?: false;
} | {
    readonly includeInput: true;
    readonly input: unknown;
};
```

## Examples

No examples yet.
