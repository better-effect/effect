# limiter

Limits how often an op runs: a call over the limit fails with `RateLimitExceeded`, or waits when `wait` is true.

```dts
export declare const limiter: (options: LimiterOptions) => <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | RateLimitExceeded, Deps<O>>;
```

## Examples

No examples yet.
