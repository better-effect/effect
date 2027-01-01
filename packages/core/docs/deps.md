# Deps

The deps type that an op needs.

```dts
export type Deps<O> = O extends Op<unknown, unknown, infer R> ? R : never;
```

## Examples

No examples yet.
