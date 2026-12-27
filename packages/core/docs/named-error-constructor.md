# NamedErrorConstructor

No summary yet.

```dts
export type NamedErrorConstructor<Name extends string> = new <Fields extends object = {}>(...args: 'name' extends keyof Fields ? [
    fieldsCannotDeclareName: never
] : {} extends Fields ? [
    fields?: Fields
] : [
    fields: Fields
]) => NamedError<Name> & Readonly<Fields>;
```

## Examples

No examples yet.
