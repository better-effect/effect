# provide

Supplies some or all dependencies of an op, so that its callers no longer pass them.

```dts
export declare function provide<A, E, R, P extends Partial<R>>(op: Op<A, E, R>, deps: P): NoInfer<Op<A, E, Omit<R, keyof P>>>;
```

## Examples

No examples yet.
