# DefaultKey

The key type of a `memo` without a `key` function: the first argument of the factory.

```dts
export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly [
] ? undefined : Args[0];
```

## Examples

No examples yet.
