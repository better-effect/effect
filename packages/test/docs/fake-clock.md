# fakeClock

## `fakeClock`

No summary yet.

```dts
export declare function fakeClock(options?: FakeClockOptions): FakeClock;
```

## `FakeClock`

No summary yet.

```dts
export interface FakeClock extends Clock {
    readonly monotonic: () => number;
    readonly advance: (ms: number) => Promise<void>;
    readonly set: (time: number) => Promise<void>;
    readonly pending: readonly number[];
}
```

## Examples

No examples yet.
