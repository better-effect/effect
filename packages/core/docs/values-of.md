# ValuesOf

The values of the ops of a list or a record, in the same shape.

```dts
export type ValuesOf<T> = {
    -readonly [K in keyof T]: ValueOf<T[K]>;
};
```

## Examples

No examples yet.
