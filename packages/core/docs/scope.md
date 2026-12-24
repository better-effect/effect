# scope

## `scope`

Runs a body that can spawn children, and waits for them before it ends unless `abandonAfter` passes first.

```dts
export declare function scope<A, E = never, R = {}>(body: (s: Scope<E, R>) => Promise<A>, options?: ScopeOptions): Op<A, E, R>;
```

## `Scope`

No summary yet.

```dts
export interface Scope<E, R> {
    readonly spawn: <A>(op: Op<A, E, R>, options?: SpawnOptions) => Task<A, E>;
    readonly abort: (reason?: unknown) => Promise<void>;
    readonly size: number;
    readonly signal: AbortSignal;
}
```

## Examples

No examples yet.
