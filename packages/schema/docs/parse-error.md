# ParseError

The failure of `decode` and `encode`: it holds the list of issues that the validator found.

```dts
export declare class ParseError extends ParseError_base<{
    readonly issues: readonly Issue[];
    readonly message: string;
}> {
    readonly input: unknown;
}
```

## Examples

No examples yet.
