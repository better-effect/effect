# ResultsOf

No summary yet.

```dts
export type ResultsOf<T> = {
    -readonly [K in keyof T]: Result<ValueOf<T[K]>, ErrorOf<T[K]>>;
};
```

## Examples

No examples yet.
