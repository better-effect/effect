# tap

Awaits `effect` for each element and passes the element on unchanged.

```dts
export declare const tap: <T>(effect: (value: T, index: number, context: {
    readonly signal: AbortSignal;
}) => unknown) => Operator<T, T>;
```

## Examples

No examples yet.
