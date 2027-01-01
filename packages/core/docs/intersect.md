# Intersect

The intersection of the members of a union type.

```dts
export type Intersect<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never;
```

## Examples

No examples yet.
