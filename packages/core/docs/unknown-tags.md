# UnknownTags

No summary yet.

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
