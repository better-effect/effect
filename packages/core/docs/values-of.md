# ValuesOf

No summary yet.

```dts
export type ValuesOf<T> = {
    -readonly [K in keyof T]: ValueOf<T[K]>;
};
```

## Examples

No examples yet.
