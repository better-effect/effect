# WiredDeps

The dependencies that a record of factories builds, each with the awaited type of its factory.

```dts
export type WiredDeps<F> = {
    readonly [K in keyof F]: F[K] extends (...args: never[]) => infer R ? Awaited<R> : never;
};
```

## Examples

No examples yet.
