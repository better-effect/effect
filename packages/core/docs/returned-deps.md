# ReturnedDeps

The deps type of what a callback returns: the deps of an op, or no deps.

```dts
export type ReturnedDeps<X> = Intersect<X extends AnyOp ? Deps<X> : {}>;
```

## Examples

No examples yet.
