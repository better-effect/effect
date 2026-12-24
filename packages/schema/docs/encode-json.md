# encodeJSON

Encodes a value with a schema and writes it as JSON text, so a cycle, a BigInt or a value with no JSON form fails with a ParseError.

```dts
export declare const encodeJSON: <S extends StandardSchema>(schema: S) => (value: InferOutput<S>) => Op<string, ParseError>;
```

## Examples

No examples yet.
