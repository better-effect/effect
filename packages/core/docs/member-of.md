# MemberOf

The union of the ops in a list or a record.

```dts
export type MemberOf<T> = T extends readonly AnyOp[] ? T[number] : T[keyof T];
```

## Examples

No examples yet.
