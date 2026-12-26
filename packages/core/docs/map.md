# map

Changes the success value of an op with a function and passes a failure through.

```dts
export declare function map<A, E, R, B>(op: Op<A, E, R>, f: (value: A) => B): NoInfer<Op<B, E, R>>;
```

## Examples

No examples yet.
