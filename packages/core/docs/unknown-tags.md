# UnknownTags

A compile error for each handler key that is no error name of the op.

```dts
export type UnknownTags<E, H> = [
    Exclude<keyof H, NameOf<E>>
] extends [
    never
] ? [
] : [
    unknownTag: Exclude<keyof H, NameOf<E>>
];
```

## Examples

No examples yet.
