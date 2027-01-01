# ReturnedError

The failure type of what a callback returns: the failures of an op, or `never`.

```dts
export type ReturnedError<X> = X extends AnyOp ? ErrorOf<X> : never;
```

## Examples

No examples yet.
