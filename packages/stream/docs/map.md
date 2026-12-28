# map

Gives the awaited result of `project` for each element, one element at a time.

```dts
export declare const map: <T, B>(project: (value: T, index: number, context: {
    readonly signal: AbortSignal;
}) => B | PromiseLike<B>) => Operator<T, B>;
```

## Examples

No examples yet.
