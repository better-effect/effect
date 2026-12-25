# BadInputs

The keys of the factories whose input the built dependencies do not match.

```dts
export type BadInputs<F> = UnsatisfiedKeys<F, WiredDeps<F>> | UnsatisfiedKeys<LiteralKeyMembers<F>, WiredDeps<F>>;
```

## Examples

No examples yet.
