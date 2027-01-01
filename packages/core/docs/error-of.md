# ErrorOf

The failure type that an op declares.

```dts
export type ErrorOf<O> = O extends Op<unknown, infer E, never> ? E : never;
```

## Examples

No examples yet.
