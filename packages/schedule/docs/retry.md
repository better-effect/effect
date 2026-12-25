# retry

Runs an op again after a failure, or after a value that `retryIf` picks, until a result is good or the options say stop.

```dts
export declare function retry<O extends AnyOp>(target: O, options: RetryOptions<ValueOf<O>, ErrorOf<O>>, ..._idempotency: RetrySafe<O>): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
```

## Examples

No examples yet.
