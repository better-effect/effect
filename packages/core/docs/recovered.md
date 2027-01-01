# Recovered

The type of an op after `recover`, without the failures that the handlers take.

```dts
export type Recovered<O, H> = Op<ValueOf<O> | HandlerReturn<H>, Exclude<ErrorOf<O>, {
    readonly name: keyof H;
}>, Deps<O>>;
```

## Examples

No examples yet.
