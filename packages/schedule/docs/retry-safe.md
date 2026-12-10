# RetrySafe

No summary yet.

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
