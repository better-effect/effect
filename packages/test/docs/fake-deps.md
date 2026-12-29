# fakeDeps

Builds the deps of a test from its scripted members; a call of any other throws `Unimplemented`.

```dts
export declare const fakeDeps: <D extends object>(scripted?: FakeDepsInput<NoInfer<D>>) => D;
```

## Examples

No examples yet.
