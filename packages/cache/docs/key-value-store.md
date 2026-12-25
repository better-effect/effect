# KeyValueStore

The key-value port that a `memo` store fits, such as a `Map` or a Keyv instance.

```dts
export interface KeyValueStore<V = unknown> {
    readonly get: (key: string) => V | undefined | PromiseLike<V | undefined>;
    readonly set: (key: string, value: V, ttl?: number) => unknown;
    readonly delete: (key: string) => unknown;
}
```

## Examples

No examples yet.
