# Result

No summary yet.

```dts
export type Result<A, E> = Ok<A> | Err<E> | {
    readonly kind: 'defect';
    readonly defect: unknown;
    readonly errors?: readonly unknown[];
} | {
    readonly kind: 'aborted';
    readonly reason: unknown;
    readonly errors?: readonly unknown[];
};
```

## Examples

No examples yet.
