# FakeClockOptions

The options of `fakeClock`: the start time, and whether its sleeps are virtual or real.

```dts
export interface FakeClockOptions {
    readonly now?: number;
    readonly sleep?: 'virtual' | 'real';
}
```

## Examples

No examples yet.
