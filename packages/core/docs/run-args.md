# RunArgs

No summary yet.

```dts
export type RunArgs<R> = {} extends R ? [
    deps?: R,
    ctx?: RunContext
] : [
    deps: R,
    ctx?: RunContext
];
```

## Examples

No examples yet.
