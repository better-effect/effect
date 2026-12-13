# NameOf

No summary yet.

```dts
export type NameOf<E> = E extends {
    readonly name: infer T extends string;
} ? T : never;
```

## Examples

No examples yet.
