# decodeJSON

Parses JSON text and checks the value against a Standard Schema, so bad text and a wrong shape both fail with a ParseError.

```dts
export declare const decodeJSON: <S extends StandardSchema>(schema: S) => (text: string) => Op<InferOutput<S>, ParseError>;
```

## Examples

No examples yet.
