# resource

Acquires a value and pairs it with a release that runs when the resource is disposed.

```dts
export declare function resource<T, E, R>(acquire: [
    T
] extends [
    never
] ? Op<T, E, R> : 0 extends 1 & T ? Op<T, E, R> : T extends {
    readonly then: unknown;
} ? ThenableRefusal : Op<T, E, R>, release: (value: T) => void | PromiseLike<void>, options?: ResourceOptions): Op<T, E, R>;
```

## Examples

No examples yet.
