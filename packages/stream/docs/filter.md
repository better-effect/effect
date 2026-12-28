# filter

Keeps the elements for which `predicate` gives a truthy value.

```dts
export declare const filter: {
    <T, S extends T>(predicate: (value: T, index: number) => value is S): Operator<T, S>;
    <T>(predicate: (value: T, index: number) => unknown): Operator<T, T>;
};
```

## Examples

No examples yet.
