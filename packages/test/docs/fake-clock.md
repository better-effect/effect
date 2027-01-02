# fakeClock

## `fakeClock`

Makes a `FakeClock` with virtual sleeps, which wake when the test moves the time, or with real sleeps.

```dts
export declare function fakeClock(options?: FakeClockOptions): FakeClock;
```

## `FakeClock`

A clock for tests: its wall time stands still until the test moves it.

```dts
export interface FakeClock extends Clock {
    readonly monotonic: () => number;
    readonly advance: (ms: number) => Promise<void>;
    readonly setTime: (time: number) => Promise<void>;
    readonly pending: readonly number[];
}
```

## Examples

No examples yet.
