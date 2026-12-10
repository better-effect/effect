# WiredDeps

No summary yet.

```dts
export type WiredDeps<F> = {
    readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R ? Awaited<R> : never;
};
```

## Examples

No examples yet.
