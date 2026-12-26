# breaker

Stops calls to an op that keeps failing, and lets a trial call find out when it works again.

```dts
export declare const breaker: (options?: BreakerOptions) => <O extends AnyOp>(target: O) => Op<ValueOf<O>, ErrorOf<O> | CircuitOpen, Deps<O>>;
```

## Examples

No examples yet.
