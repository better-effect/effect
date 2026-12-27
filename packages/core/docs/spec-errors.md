# SpecErrors

No summary yet.

```dts
export type SpecErrors<S> = S extends {
    readonly errors: infer E;
} ? E : never;
```

## Examples

No examples yet.
