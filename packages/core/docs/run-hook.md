# RunHook

No summary yet.

```dts
export type RunHook = <A, E, R>(name: string, deps: R, ctx: RunContext, next: (deps: R, fields?: HookFields) => Promise<Ok<A> | Err<E>>) => Promise<Ok<A> | Err<E>>;
```

## Examples

No examples yet.
