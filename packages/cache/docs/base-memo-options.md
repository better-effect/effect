# BaseMemoOptions

The options of `memo` that every factory can use: time to live, capacity and `inFlight`.

```dts
export interface BaseMemoOptions<A, E, K extends MemoKey = MemoKey> {
    readonly ttl?: number | ((result: Result<A, E>, key: K) => number);
    readonly capacity?: number;
    readonly inFlight?: 'share' | 'separate';
}
```

## Examples

No examples yet.
