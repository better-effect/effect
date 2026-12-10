# NamedErrorConstructor

No summary yet.

```dts
export interface NamedErrorConstructor<Tag extends string> {
    new <Fields extends object = {}>(...args: 'name' extends keyof Fields ? [
        fieldsCannotDeclareName: never
    ] : {} extends Fields ? [
        fields?: Fields
    ] : [
        fields: Fields
    ]): NamedError<Tag> & Readonly<Fields>;
}
```

## Examples

No examples yet.
