# mapError

Changes the error of a failed op with a function and passes a success through.

```dts
export declare function mapError<A, E, R, E2>(op: Op<A, E, R>, f: (error: E) => E2): NoInfer<Op<A, E2, R>>;
```

## Examples

No examples yet.
