# Factories

The map of factories that builds the dependencies `D`, with one factory for each key.

```dts
export type Factories<D, E = never> = {
    readonly [K in keyof D]: (deps: D, context: FactoryContext<E>) => D[K] | PromiseLike<D[K]>;
};
```

## Examples

No examples yet.
