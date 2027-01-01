# RunArgs

The arguments of `run` after the op: the deps are optional when the op needs none.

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
