# RunArgs

No summary yet.

```dts
export type RunArgs<R> = {} extends R ? [
    deps?: R,
    ctx?: RunOptions
] : [
    deps: R,
    ctx?: RunOptions
];
```

## Examples

No examples yet.
