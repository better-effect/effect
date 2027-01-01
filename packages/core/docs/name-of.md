# NameOf

The literal `name` type of an error type.

```dts
export type NameOf<E> = E extends {
    readonly name: infer T extends string;
} ? T : never;
```

## Examples

No examples yet.
