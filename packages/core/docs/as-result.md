# asResult

Runs an op and returns its success or failure as a value, and still throws an abort or a defect.

```dts
export declare function asResult<A, E, R>(target: Op<A, E, R>): NoInfer<Op<Result<A, E>, never, R>>;
```

## Examples

No examples yet.
