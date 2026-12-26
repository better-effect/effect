# LimiterOptions

The options of `limiter`: how many calls run in a window of milliseconds, and the store and key of a shared budget.

```dts
export type LimiterOptions = LimiterBase & ({
    readonly store?: undefined;
    readonly key?: undefined;
} | {
    readonly store: KeyValueStore<string>;
    readonly key: string;
});
```

## Examples

No examples yet.
