# Memoized

A memoized factory: the same arguments as the factory, and the same op type.

```dts
export interface Memoized<Args extends readonly unknown[], A, E, R, K extends MemoKey = Extract<DefaultKey<Args>, MemoKey>> {
    (...args: Args): Op<A, E, R>;
    readonly invalidate: (...key: KeyArg<K>) => void;
    readonly invalidateIf: (predicate: (key: K, result: Result<A, E>) => boolean) => void;
    readonly invalidateAll: () => void;
    readonly refresh: (...args: Args) => Op<A, E, R>;
    readonly peek: (...key: KeyArg<K>) => Result<A, E> | undefined;
    readonly set: (key: K, value: A) => void;
    readonly has: (...key: KeyArg<K>) => boolean;
    readonly size: number;
}
```

## Examples

No examples yet.
