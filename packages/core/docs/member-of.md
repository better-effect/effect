# MemberOf

No summary yet.

```dts
export type MemberOf<T> = T extends readonly AnyOp[] ? T[number] : T[keyof T];
```

## Examples

No examples yet.
