# IdSource

A source of UUIDs and random bytes: the type of the `ids` dep of an op.

```dts
export interface IdSource {
    readonly randomUUID: () => string;
    readonly randomBytes: (length: number) => Uint8Array;
}
```

## Examples

No examples yet.
