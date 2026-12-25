# memo

Caches the outcomes of an op factory under the key that `key` makes from its arguments.

```dts
export declare function memo<Args extends readonly unknown[], A, E, R, K extends MemoKey>(factory: (...args: Args) => Op<A, E, R>, options: BaseMemoOptions<NoInfer<A>, NoInfer<E>, K> & {
    readonly key: (...args: Args) => K;
}): Memoized<Args, A, E, R>;

export declare function memo<Args extends readonly [
] | readonly [
    key: MemoKey
], A, E, R>(factory: (...args: Args) => Op<A, E, R>, options?: BaseMemoOptions<NoInfer<A>, NoInfer<E>, DefaultKey<Args>> & {
    readonly key?: undefined;
}): Memoized<Args, A, E, R>;
```

## Examples

No examples yet.
