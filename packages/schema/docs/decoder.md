# Decoder

A function that checks an unknown input and gives an op with the typed value or a `ParseError`.

```dts
export type Decoder<Out> = (input: unknown) => Op<Out, ParseError>;
```

## Examples

No examples yet.
