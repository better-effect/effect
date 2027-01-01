# resource

## `resource`

Acquires a value and pairs it with a release that runs when the resource is disposed.

```dts
export declare function resource<T, E, R>(acquire: Op<T, E, R>, release: (value: T) => void | PromiseLike<void>, options?: ResourceOptions): Op<Resource<T>, E, R>;
```

## `Resource`

A value that is released when its `await using` block ends.

```dts
export interface Resource<T> extends AsyncDisposable {
    readonly value: T;
}
```

## Examples

No examples yet.
