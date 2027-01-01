# SpawnOptions

The options of `spawn` in a scope: a key for the child and a signal that aborts it.

```dts
export interface SpawnOptions {
    readonly key?: PropertyKey;
    readonly signal?: AbortSignal;
}
```

## Examples

No examples yet.
