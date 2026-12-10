# FactoryError

No summary yet.

```dts
export type FactoryError<Fn> = Fn extends (deps: never, context: infer C) => unknown ? unknown extends C ? never : C extends FactoryContext<infer E> ? E : never : never;
```

## Examples

No examples yet.
