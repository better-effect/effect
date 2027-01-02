# op

## `op`

Makes an op from a name and an async body.

```dts
export declare function op<Spec extends OpSpec = {}>(name: string): <A>(body: (ctx: OpContext<SpecErrors<Spec>, SpecDeps<Spec>>) => Promise<A>) => Op<A, SpecErrors<Spec>, SpecDeps<Spec>>;
```

## `Op`

No summary yet.

```dts
export type Op<A, E = never, R = {}> = (deps: R, ctx?: RunContext) => Promise<Result<A, E>>;
```

## Examples

No examples yet.
