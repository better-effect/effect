# race

No summary yet.

```dts
export declare function race<const T extends readonly AnyOp[]>(ops: T): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;

export declare function race<A, E, R>(ops: Iterable<Op<A, E, R>>): NoInfer<Op<A, E, R>>;
```

## Examples

No examples yet.
