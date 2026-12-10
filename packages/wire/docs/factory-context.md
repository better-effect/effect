# FactoryContext

No summary yet.

```dts
export interface FactoryContext<E = never> {
    readonly signal: AbortSignal;
    readonly fail: {
        bivariant(error: E): never;
    }['bivariant'];
    readonly use: {
        bivariant<A>(sub: Op<A, E>): Promise<A>;
    }['bivariant'];
}
```

## Examples

No examples yet.
