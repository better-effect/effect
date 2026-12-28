# Encoder

A function that turns a typed value back into its input form and gives an op that can fail with a `ParseError`.

```dts
export type Encoder<In, Out> = (value: Out) => Op<In, ParseError>;
```

## Examples

No examples yet.
