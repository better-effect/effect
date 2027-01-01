# ReturnedValue

The value type of what a callback returns: the value of an op, or the awaited value.

```dts
export type ReturnedValue<X> = X extends AnyOp ? ValueOf<X> : Awaited<X>;
```

## Examples

No examples yet.
