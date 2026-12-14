# resource

## `resource`

No summary yet.

```dts
export declare function resource<T, E, R>(acquire: Op<T, E, R>, release: (value: T) => void | PromiseLike<void>, options?: ResourceOptions): Op<Resource<T>, E, R>;
```

## `Resource`

No summary yet.

```dts
export interface Resource<T> extends AsyncDisposable {
    readonly value: T;
}
```

## Examples

No examples yet.
