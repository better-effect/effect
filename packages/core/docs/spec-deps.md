# SpecDeps

The deps type that an `OpSpec` declares.

```dts
export type SpecDeps<S> = S extends {
    readonly deps: infer R;
} ? R : {};
```

## Examples

No examples yet.
