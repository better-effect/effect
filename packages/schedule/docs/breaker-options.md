# BreakerOptions

The options of `breaker`: when it opens, how long it stays open, how many trials close it and where its state lives.

```dts
export type BreakerOptions = {
    readonly failureThreshold?: number;
    readonly cooldown?: number;
    readonly halfOpenTrials?: number;
} & ({
    readonly store?: undefined;
    readonly key?: undefined;
} | {
    readonly store: KeyValueStore<BreakerRecord>;
    readonly key: string;
});
```

## Examples

No examples yet.
