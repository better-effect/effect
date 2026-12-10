# err

## `err`

No summary yet.

```dts
export declare function err<E>(error: E): Err<E>;
```

## `Err`

No summary yet.

```dts
export interface Err<E> {
    readonly kind: 'failure';
    readonly error: E;
    readonly errors?: readonly unknown[];
}
```

## Examples

No examples yet.
