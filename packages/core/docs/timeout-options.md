# TimeoutOptions

The options of `timeout`: the op to run when the time limit passes.

```dts
export interface TimeoutOptions<X extends AnyOp> {
    readonly orElse: () => X;
}
```

## Examples

No examples yet.
