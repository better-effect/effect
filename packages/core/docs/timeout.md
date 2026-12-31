# timeout

Ends with `TimeoutLimitError`, or with the fallback, when the op has not finished within the limit.

```dts
export declare function timeout<A, E, R>(op: Op<A, E, R> & Idempotent, ms: number): NoInfer<Op<A, E | TimeoutLimitError, R> & Idempotent>;

export declare function timeout<A, E, R>(op: Op<A, E, R>, ms: number): NoInfer<Op<A, E | TimeoutLimitError, R>>;

export declare function timeout<A, E, R, X extends AnyOp>(op: Op<A, E, R>, ms: number, options: TimeoutOptions<X>): NoInfer<Op<A | ReturnedValue<X>, E | ReturnedError<X>, R & ReturnedDeps<X>>>;
```

## Examples

No examples yet.
