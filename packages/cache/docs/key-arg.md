# KeyArg

A key parameter that can be left out when the key type includes `undefined`.

```dts
export type KeyArg<K> = undefined extends K ? [
    key?: K
] : [
    key: K
];
```

## Examples

No examples yet.
