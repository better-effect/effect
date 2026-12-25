# RetrySafe

The type check of `retry` that asks for `idempotent` when the op can end with a `TimeoutLimitError`.

```dts
export type RetrySafe<O> = 0 extends 1 & ErrorOf<O> ? [
] : [
    Extract<ErrorOf<O>, {
        readonly name: 'TimeoutLimitError';
    }>
] extends [
    never
] ? [
] : O extends Idempotent ? [
] : [
    markTheOpIdempotent: never
];
```

## Examples

No examples yet.
