# race

Runs a list of ops, ends with the first one that succeeds or fails, and aborts the others.

```dts
export declare function race<const T extends readonly AnyOp[]>(ops: T, options?: RaceOptions): NoInfer<Op<ValueOf<T[number]>, ErrorOf<T[number]>, DepsOfAll<T>>>;

export declare function race<A, E, R>(ops: Iterable<Op<A, E, R>>, options?: RaceOptions): NoInfer<Op<A, E, R>>;
```

## Examples

No examples yet.
