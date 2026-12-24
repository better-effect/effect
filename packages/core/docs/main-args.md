# MainArgs

The arguments of `runMain` after the op, with required options when the op needs deps.

```dts
export type MainArgs<A, E, R> = {} extends R ? [
    options?: MainOptions<A, E, R>
] : [
    options: MainOptions<A, E, R> & {
        readonly deps: R;
    }
];
```

## Examples

No examples yet.
