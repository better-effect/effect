# HandlerReturn

The union of the values that the handlers of `recover` return.

```dts
export type HandlerReturn<H> = {
    [K in keyof H]: H[K] extends (error: never) => infer X ? Awaited<X> : never;
}[keyof H];
```

## Examples

No examples yet.
