# FactoryContext

No summary yet.

```dts
export interface FactoryContext<E = never> {
    readonly signal: AbortSignal;
    readonly fail: Bivariant<E>['fail'];
    readonly use: Bivariant<E>['use'];
}
```

## Examples

No examples yet.
