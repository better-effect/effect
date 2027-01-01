# ResultsOf

The results of the ops of a list or a record, in the same shape.

```dts
export type ResultsOf<T> = {
    -readonly [K in keyof T]: Result<ValueOf<T[K]>, ErrorOf<T[K]>>;
};
```

## Examples

No examples yet.
