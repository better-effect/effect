# Memoized

The function that `memo` returns: the same arguments, and an op with the same result types.

```dts
export type Memoized<Args extends readonly unknown[], A, E, R> = (...args: Args) => Op<A, E, R>;
```

## Examples

No examples yet.
