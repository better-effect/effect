# retry

No summary yet.

```dts
export declare function retry<O extends AnyOp>(target: O, options: RetryOptions<ValueOf<O>, ErrorOf<O>>, ..._idempotency: RetrySafe<O>): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
```

## Examples

No examples yet.
