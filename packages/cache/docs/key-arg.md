# KeyArg

The argument list of a function that takes a key, optional when the key can be `undefined`.

```dts
export type KeyArg<K> = undefined extends K ? [
    key?: K
] : [
    key: K
];
```

## Examples

No examples yet.
