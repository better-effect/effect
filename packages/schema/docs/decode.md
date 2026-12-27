# decode

Makes a decoder from a schema: it checks an unknown input and fails with a `ParseError` when the input does not match.

```dts
export declare function decode<S extends StandardSchema>(schema: S): Decoder<InferOutput<S>>;
```

## Examples

No examples yet.
