# KeyArg

No summary yet.

```dts
export type KeyArg<K> = undefined extends K ? [
    key?: K
] : [
    key: K
];
```

## Examples

No examples yet.
