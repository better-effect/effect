# Memoized

A memoized factory: the same arguments as the factory, and the same op type.

```dts
export type Memoized<Args extends readonly unknown[], A, E, R> = (...args: Args) => Op<A, E, R>;
```

## Examples

No examples yet.
