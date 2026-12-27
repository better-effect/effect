# Factories

A record with one factory for each dependency of `D`, where each factory receives all of `D`.

```dts
export type Factories<D, E = never> = {
    readonly [K in keyof D]: (deps: D, context: FactoryContext<E>) => D[K] | PromiseLike<D[K]>;
};
```

## Examples

No examples yet.
