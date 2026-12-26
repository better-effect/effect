# Issue

One problem that a validator found: a message and the path to the value.

```dts
export interface Issue {
    readonly message: string;
    readonly path: readonly PropertyKey[];
}
```

## Examples

No examples yet.
