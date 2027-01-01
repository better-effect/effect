# RunContext

The options of one run, which every op passes on to the ops that it uses.

```dts
export interface RunContext {
    readonly signal?: AbortSignal;
    readonly clock?: Clock;
    readonly random?: () => number;
    readonly attempt?: number;
    readonly waitUntil?: (work: Work) => void;
    readonly shutdown?: AbortSignal;
    readonly detachGraceMs?: number;
    readonly runHook?: RunHook;
    readonly dev?: {
        readonly stack?: boolean;
    };
}
```

## Examples

No examples yet.
