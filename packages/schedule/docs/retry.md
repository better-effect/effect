# retry

`times: Infinity` is for migrated retries; `no-unbounded-retry` reports new uses outside deprecated code.

```dts
export declare function retry<O extends AnyOp>(target: O, options: RetryOptions<ValueOf<O>, ErrorOf<O>>, ..._idempotency: RetrySafe<O>): Op<ValueOf<O>, ErrorOf<O>, Deps<O>>;
```

## Examples

No examples yet.
