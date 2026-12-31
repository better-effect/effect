# expectFailure

No summary yet.

```dts
export declare function expectFailure<A, E, T extends NameOf<E>>(outcome: Result<A, E>, tag: T): Extract<E, {
    readonly name: T;
}>;
```

## Examples

No examples yet.
