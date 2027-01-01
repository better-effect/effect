# ValueOf

The value type that an op ends with.

```dts
export type ValueOf<O> = O extends Op<infer A, unknown, never> ? A : never;
```

## Examples

No examples yet.
