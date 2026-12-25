# DefaultKey

The type of the key when `memo` gets no `key` option: the first argument of the factory.

```dts
export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly [
] ? undefined : Args[0];
```

## Examples

No examples yet.
