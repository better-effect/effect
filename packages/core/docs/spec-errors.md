# SpecErrors

The failure type that an `OpSpec` declares.

```dts
export type SpecErrors<S> = S extends {
    readonly errors: infer E;
} ? E : never;
```

## Examples

No examples yet.
