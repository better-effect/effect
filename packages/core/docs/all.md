# all

Runs a list or record of ops and returns the values in the same shape, or the first failure.

```dts
export declare function all<const T extends OpCollection>(ops: T, options?: AllOptions): NoInfer<Op<ValuesOf<T>, ErrorOf<MemberOf<T>>, DepsOfAll<T>>>;

export declare function all<A, E, R>(ops: Iterable<Op<A, E, R>>, options?: AllOptions): NoInfer<Op<A[], E, R>>;
```

## Examples

No examples yet.
