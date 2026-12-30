# KeyArg

The argument list for a key, which is optional when the key can be `undefined`.

```dts
export type KeyArg<K> = undefined extends K ? [
    key?: K
] : [
    key: K
];
```

## Examples

No examples yet.
