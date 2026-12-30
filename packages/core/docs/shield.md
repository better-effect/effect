# shield

Runs an op to its end without passing it the abort signal of the caller.

```dts
export declare function shield<A, E, R>(target: Op<A, E, R>): NoInfer<Op<A, E, R>>;
```

## Examples

No examples yet.
