# RunContext

No summary yet.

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
}
```

## Examples

No examples yet.
