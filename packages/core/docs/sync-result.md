# SyncResult

No summary yet.

```dts
export type SyncResult<A, E> = Exclude<Result<A, E>, {
    readonly kind: 'aborted';
}>;
```

## Examples

No examples yet.
