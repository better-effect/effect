# SpecDeps

No summary yet.

```dts
export type SpecDeps<S> = S extends {
    readonly deps: infer R;
} ? R : {};
```

## Examples

No examples yet.
