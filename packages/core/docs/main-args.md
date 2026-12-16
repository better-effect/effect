# MainArgs

No summary yet.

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
