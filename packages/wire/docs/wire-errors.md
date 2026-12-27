# WireErrors

The union of the error types that the factories of a record declare.

```dts
export type WireErrors<F> = F extends unknown ? {
    [K in keyof F]-?: FactoryError<F[K]>;
}[keyof F] : never;
```

## Examples

No examples yet.
