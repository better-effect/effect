# WireErrorClass

An error class accepted by `failureSchema`.

```dts
export interface WireErrorClass {
    readonly prototype: NamedError<string>;
    new (fields: never): NamedError<string>;
}
```

## Examples

No examples yet.
