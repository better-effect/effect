# BaseMemoOptions

The options of `memo` that do not depend on the arguments of the factory.

```dts
export interface BaseMemoOptions<A, E, K extends MemoKey = MemoKey> {
    readonly ttl?: number | ((result: Result<A, E>, key: K) => number);
    readonly capacity?: number;
    readonly inFlight?: 'share' | 'separate';
    readonly persist?: MemoPersistOptions<A, E>;
}
```

## Examples

No examples yet.
