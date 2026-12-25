# MemoPersistOptions

The store, namespace and validators of the persistent tier of `memo`.

```dts
export interface MemoPersistOptions<A, E> {
    readonly store: KeyValueStore<StoredEntry>;
    readonly namespace: string;
    readonly value: StandardSchemaLike<A>;
    readonly failure?: StandardSchemaLike<E>;
}
```

## Examples

No examples yet.
