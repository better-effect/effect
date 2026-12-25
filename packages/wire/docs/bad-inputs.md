# BadInputs

The keys of the factories that read a missing dependency or a dependency of the wrong type.

```dts
export type BadInputs<F> = {
    [K in keyof F]: WiredDeps<F> extends InputOf<F[K]> ? never : K;
}[keyof F];
```

## Examples

No examples yet.
