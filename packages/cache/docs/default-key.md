# DefaultKey

No summary yet.

```dts
export type DefaultKey<Args extends readonly unknown[]> = Args extends readonly [
] ? undefined : Args[0];
```

## Examples

No examples yet.
