# settle

Runs an op and returns how it ended as a value, also when it was aborted or threw.

```dts
export declare function settle<A, E, R>(target: Op<A, E, R>): NoInfer<Op<Result<A, E>, never, R>>;
```

## Examples

No examples yet.
