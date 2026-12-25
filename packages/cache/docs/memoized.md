# Memoized

The function that `memo` returns: it takes the arguments of the factory and gives an op.

```dts
export type Memoized<Args extends readonly unknown[], A, E, R> = (...args: Args) => Op<A, E, R>;
```

## Examples

No examples yet.
