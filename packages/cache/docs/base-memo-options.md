# BaseMemoOptions

No summary yet.

```dts
export interface BaseMemoOptions<A, E, K extends MemoKey = MemoKey> {
    readonly ttl?: number | ((result: Result<A, E>, key: K) => number);
    readonly capacity?: number;
    readonly inFlight?: 'share' | 'separate';
}
```

## Examples

No examples yet.
