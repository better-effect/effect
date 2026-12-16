# OpContext

No summary yet.

```dts
export interface OpContext<E, R> {
    readonly deps: R;
    readonly signal: AbortSignal;
    readonly use: <A>(sub: Op<A, E, R>) => Promise<A>;
    readonly fail: (error: E) => never;
    readonly now: () => number;
    readonly sleep: (ms: number, options?: SleepOptions) => Promise<void>;
    readonly random: () => number;
    readonly attempt: number;
    readonly waitUntil: (sub: Op<unknown, unknown, R>) => void;
}
```

## Examples

No examples yet.
