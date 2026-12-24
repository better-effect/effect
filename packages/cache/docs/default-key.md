# DefaultKey

The key that `memo` uses when no `key` function is given: the first argument of the call.

```dts
export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly [
] ? undefined : Args[0];
```

## Examples

No examples yet.
