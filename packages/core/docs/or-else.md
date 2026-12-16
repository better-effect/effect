# orElse

No summary yet.

```dts
export declare function orElse<A, E, R, X extends AnyOp>(op: Op<A, E, R>, handler: (error: E) => X): NoInfer<Op<A | ReturnedValue<X>, ReturnedError<X>, R & ReturnedDeps<X>>>;
```

## Examples

No examples yet.
