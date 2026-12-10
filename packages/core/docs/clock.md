# Clock

No summary yet.

```dts
export interface Clock {
    now(): number;
    sleep(ms: number, options?: SleepOptions): Promise<void>;
    monotonic?(): number;
}
```

## Examples

No examples yet.
