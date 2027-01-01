# DepsOfAll

The deps that all ops of a list or a record need together.

```dts
export type DepsOfAll<T> = Intersect<Deps<MemberOf<T>>>;
```

## Examples

No examples yet.
