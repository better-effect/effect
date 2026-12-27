# Clock

No summary yet.

```dts
export interface Clock {
    readonly now: () => number;
    readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
    readonly monotonic?: () => number;
}
```

## Examples

No examples yet.
