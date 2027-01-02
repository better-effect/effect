# FormatIssuesOptions

The `includeInput` option (default: `false`) tells `formatIssues` to include the input value in each line.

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
