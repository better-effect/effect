# FakeDepsInput

What `fakeDeps` accepts: any subset of the deps, and for each port only the members a test needs.

```dts
export type FakeDepsInput<D> = {
    readonly [K in keyof D]?: D[K] extends (...args: never) => unknown ? D[K] : D[K] extends object ? Partial<D[K]> : D[K];
};
```

## Examples

No examples yet.
