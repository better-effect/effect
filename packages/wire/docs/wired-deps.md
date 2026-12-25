# WiredDeps

The dependencies that a map of factories builds: the awaited result of each factory under its key.

```dts
export type WiredDeps<F> = {
    readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R ? Awaited<R> : never;
};
```

## Examples

No examples yet.
