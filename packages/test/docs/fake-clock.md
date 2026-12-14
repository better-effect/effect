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
    monotonic(): number;
    advance(ms: number): Promise<void>;
    set(time: number): Promise<void>;
    readonly pending: readonly number[];
}
```

## Examples

No examples yet.
