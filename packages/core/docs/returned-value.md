# ReturnedValue

No summary yet.

```dts
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
```

## Examples

No examples yet.
