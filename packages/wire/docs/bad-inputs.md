# BadInputs

The keys of the factories whose input the built dependencies do not match.

```dts
export type BadInputs<F> = {
    [K in keyof F]: WiredDeps<F> extends InputOf<F[K]> ? never : K;
}[keyof F];
```

## Examples

No examples yet.
