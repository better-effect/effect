# MemoOptions

The options of `memo`, with a `key` function when the function takes arguments.

```dts
export type MemoOptions<Args extends readonly unknown[], A, E, K extends MemoKey = MemoKey> = BaseMemoOptions<A, E, K> & (Args extends readonly [
] ? {
    readonly key?: undefined;
} : {
    readonly key: (...args: Args) => K;
});
```

## Examples

No examples yet.
