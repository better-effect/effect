# WireErrors

No summary yet.

```dts
export type WireErrors<F> = F extends unknown ? {
    [K in keyof F]-?: FactoryError<F[K]>;
}[keyof F] : never;
```

## Examples

No examples yet.
