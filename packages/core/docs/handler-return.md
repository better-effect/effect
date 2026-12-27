# HandlerReturn

No summary yet.

```dts
export type HandlerReturn<H> = {
    [K in keyof H]: H[K] extends (error: never) => infer X ? Awaited<X> : never;
}[keyof H];
```

## Examples

No examples yet.
