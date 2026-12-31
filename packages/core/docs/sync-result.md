# SyncResult

No summary yet.

```dts
export type SyncResult<A, E> = Exclude<Result<A, E>, {
    readonly kind: 'aborted';
}>;
```

## Examples

Narrow a `SyncResult` by its `kind` before you read the payload:

- `ok` holds the return of the call in `value`.
- `failure` holds the mapped failure in `error`.
- `defect` holds the unexpected thrown value in `defect`.

See [the JSON example](./airlock-sync.md) of `airlockSync`.
