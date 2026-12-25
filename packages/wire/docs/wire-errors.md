# WireErrors

The type of all failures that the factories of a map can end the build with.

```dts
export type WireErrors<F> = F extends unknown ? {
    [K in keyof F]-?: FactoryError<F[K]>;
}[keyof F] : never;
```

## Examples

No examples yet.
