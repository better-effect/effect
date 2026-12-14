# Factories

No summary yet.

```dts
export type Factories<D, E = never> = {
    readonly [K in keyof D]: (deps: D, context: FactoryContext<E>) => D[K] | PromiseLike<D[K]>;
};
```

## Examples

No examples yet.
