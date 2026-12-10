# allSettled

No summary yet.

```dts
export declare function allSettled<const T extends OpCollection>(ops: T, options?: AllOptions): NoInfer<Op<ResultsOf<T>, never, DepsOfAll<T>>>;

export declare function allSettled<A, E, R>(ops: Iterable<Op<A, E, R>>, options?: AllOptions): NoInfer<Op<Result<A, E>[], never, R>>;
```

## Examples

No examples yet.
