# tap

Runs a function on the success value of an op and keeps the result of the op.

```dts
export declare function tap<A, E, R>(op: Op<A, E, R>, f: (value: A) => unknown): NoInfer<Op<A, E, R>>;
```

## Examples

No examples yet.
