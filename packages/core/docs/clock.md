# Clock

The time source of a run: the current time, a sleep, and an optional monotonic reading.

```dts
export interface Clock {
    readonly now: () => number;
    readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
    readonly monotonic?: () => number;
}
```

## Examples

No examples yet.
