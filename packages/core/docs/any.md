# any

Runs a list of ops and returns the first success, or the last failure if all fail.

```dts
export declare function any<const T extends readonly AnyOp[]>(ops: T): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;

export declare function any<A, E, R>(ops: Iterable<Op<A, E, R>>): NoInfer<Op<A, E, R>>;
```

## Examples

No examples yet.
