# provide

No summary yet.

```dts
export declare function provide<A, E, R, P extends Partial<R>>(op: Op<A, E, R>, deps: P): NoInfer<Op<A, E, Omit<R, keyof P>>>;
```

## Examples

No examples yet.
