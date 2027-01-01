# FormatIssuesOptions

The options of `formatIssues`: the `includeInput` option (default: `false`) controls whether each line shows the found value.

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
